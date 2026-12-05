/// The device-side mDNS/DNS-SD bridge behind
/// `wx.startLocalServiceDiscovery` (ADR 039, PHASE 4).
///
/// The page never gets a multicast socket. [MiniAppMdnsClient] owns the
/// `multicast_dns` resolver, watches one service type for at most 30 seconds
/// (WeChat's documented limit), and reports found, lost, resolve-failure and
/// stop events through the host's `localServiceEvent` command. A fake
/// [MiniAppMdns] is injected in tests; a refused start is an error code, never
/// a made-up service.
library;

import 'dart:async';

import 'package:multicast_dns/multicast_dns.dart';

/// An mDNS call the host refused or could not complete.
class MiniAppMdnsFailure implements Exception {
  const MiniAppMdnsFailure(this.code, this.message);

  /// A WeChat-style code, e.g. `API_INVALID_ARGUMENT`.
  final String code;

  /// A short message safe to show in the page's `fail` callback.
  final String message;

  @override
  String toString() => 'MiniAppMdnsFailure($code): $message';
}

/// Receives every discovery event while a search is running.
///
/// The event name is one of `found`, `lost`, `resolveFail` or `stop`; the data
/// map matches the payload WeChat documents for the matching `wx.on*` API.
typedef MiniAppMdnsSink = void Function(
  String event,
  Map<String, Object?> data,
);

/// The device search behind `wx.startLocalServiceDiscovery`.
///
/// One search runs at a time. `start` completes once the multicast client is
/// listening; `stop` releases it. Events are delivered through the sink passed
/// to `start`. The 30-second automatic stop emits a final `stop` event, like
/// WeChat; a manual `stop()` does not, because the host answers the page call
/// and pushes the event itself.
abstract class MiniAppMdns {
  Future<void> start(String serviceType, MiniAppMdnsSink sink);

  Future<void> stop();
}

/// The DNS-SD implementation used on a device.
class MiniAppMdnsClient implements MiniAppMdns {
  MiniAppMdnsClient({
    this.autoStopAfter = const Duration(seconds: 30),
    this.patrolInterval = const Duration(seconds: 3),
    this.lookupTimeout = const Duration(seconds: 2),
    MDnsClient Function()? clientFactory,
  }) : _clientFactory = clientFactory ?? MDnsClient.new;

  /// WeChat stops a discovery automatically after 30 seconds.
  final Duration autoStopAfter;

  /// How often a running search re-asks for the service list. Re-asking is how
  /// a service that vanished is noticed: DNS-SD has no reliable goodbye here.
  final Duration patrolInterval;

  /// How long one PTR/SRV/A lookup listens before the next patrol.
  final Duration lookupTimeout;

  final MDnsClient Function() _clientFactory;

  MDnsClient? _client;
  String? _serviceType;
  String? _fqdn;
  MiniAppMdnsSink? _sink;
  Timer? _patrolTimer;
  Timer? _autoStopTimer;
  bool _running = false;
  bool _patrolling = false;

  /// Services that answered at least once, and how many patrols missed them.
  final Set<String> _known = <String>{};
  final Map<String, int> _missing = <String, int>{};
  final Set<String> _resolving = <String>{};

  /// Start a search for [serviceType] (`_http._tcp`).
  ///
  /// Throws [MiniAppMdnsFailure] when a search is already running
  /// (`scan task already exist.`) or the multicast client cannot start.
  @override
  Future<void> start(String serviceType, MiniAppMdnsSink sink) async {
    if (_running) {
      throw const MiniAppMdnsFailure(
        'API_INVALID_ARGUMENT',
        'scan task already exist.',
      );
    }
    final normalized = serviceType.trim();
    if (!_validServiceType(normalized)) {
      throw const MiniAppMdnsFailure(
        'API_INVALID_ARGUMENT',
        'serviceType is invalid.',
      );
    }

    final client = _clientFactory();
    try {
      await client.start();
    } on Object catch (error) {
      try {
        client.stop();
      } on Object {
        // A client that never started has nothing to release.
      }
      throw MiniAppMdnsFailure('API_FAILED', 'mDNS could not start: $error');
    }

    _client = client;
    _serviceType = normalized;
    _fqdn = _fqdnOf(normalized);
    _sink = sink;
    _running = true;
    _autoStopTimer = Timer(autoStopAfter, _autoStop);
    _schedulePatrol(immediate: true);
  }

  /// Stop the running search and release the multicast client.
  ///
  /// Idempotent: stopping when nothing runs is a no-op. A manual stop does not
  /// emit a `stop` event; the host pushes it after answering the page.
  @override
  Future<void> stop() async {
    if (!_running) return;
    _running = false;
    _patrolTimer?.cancel();
    _patrolTimer = null;
    _autoStopTimer?.cancel();
    _autoStopTimer = null;
    final client = _client;
    _client = null;
    _known.clear();
    _missing.clear();
    _resolving.clear();
    _sink = null;
    if (client != null) {
      try {
        client.stop();
      } on Object {
        // The multicast client may already be gone; teardown is best effort.
      }
    }
  }

  void _autoStop() {
    if (!_running) return;
    final sink = _sink;
    unawaited(() async {
      await stop();
      sink?.call('stop', const <String, Object?>{});
    }());
  }

  void _schedulePatrol({bool immediate = false}) {
    _patrolTimer?.cancel();
    if (!_running) return;
    _patrolTimer = Timer(
      immediate ? Duration.zero : patrolInterval,
      () => unawaited(_patrol()),
    );
  }

  Future<void> _patrol() async {
    final client = _client;
    final fqdn = _fqdn;
    if (!_running || client == null || fqdn == null || _patrolling) return;
    _patrolling = true;
    final seen = <String>{};
    try {
      final query = ResourceRecordQuery.serverPointer(fqdn);
      await for (final record
          in client.lookup<PtrResourceRecord>(query, timeout: lookupTimeout)) {
        if (!_running) return;
        seen.add(record.domainName);
        await _resolve(client, record.domainName);
      }
      if (!_running) return;
      _sweep(seen);
    } on Object {
      // A lost multicast packet or a sleeping radio is transient; the next
      // patrol re-asks instead of reporting a fabricated failure.
    } finally {
      _patrolling = false;
      if (_running) _schedulePatrol();
    }
  }

  Future<void> _resolve(MDnsClient client, String name) async {
    if (_known.contains(name) || _resolving.contains(name)) return;
    _resolving.add(name);
    try {
      SrvResourceRecord? service;
      final query = ResourceRecordQuery.service(name);
      await for (final record
          in client.lookup<SrvResourceRecord>(query, timeout: lookupTimeout)) {
        service = record;
        break;
      }
      if (!_running) return;
      if (service == null) {
        _emitResolveFail(name);
        return;
      }
      final ip = await _resolveAddress(client, service.target);
      if (!_running) return;
      if (ip == null) {
        _emitResolveFail(name);
        return;
      }
      _known.add(name);
      _missing.remove(name);
      _sink?.call('found', <String, Object?>{
        'serviceType': _serviceType!,
        'serviceName': _instanceNameOf(name),
        'ip': ip,
        'port': service.port,
      });
    } on Object {
      if (_running) _emitResolveFail(name);
    } finally {
      _resolving.remove(name);
    }
  }

  Future<String?> _resolveAddress(MDnsClient client, String target) async {
    final ipv4 = ResourceRecordQuery.addressIPv4(target);
    await for (final record
        in client.lookup<IPAddressResourceRecord>(ipv4, timeout: lookupTimeout)) {
      return record.address.address;
    }
    final ipv6 = ResourceRecordQuery.addressIPv6(target);
    await for (final record
        in client.lookup<IPAddressResourceRecord>(ipv6, timeout: lookupTimeout)) {
      return record.address.address;
    }
    return null;
  }

  /// Report the services that stopped answering for two patrols in a row.
  void _sweep(Set<String> seen) {
    final gone = <String>[];
    for (final name in _known) {
      if (seen.contains(name)) {
        _missing.remove(name);
        continue;
      }
      final misses = (_missing[name] ?? 0) + 1;
      _missing[name] = misses;
      if (misses >= 2) gone.add(name);
    }
    for (final name in gone) {
      _known.remove(name);
      _missing.remove(name);
      _sink?.call('lost', <String, Object?>{
        'serviceType': _serviceType!,
        'serviceName': _instanceNameOf(name),
      });
    }
  }

  void _emitResolveFail(String name) {
    _sink?.call('resolveFail', <String, Object?>{
      'serviceType': _serviceType!,
      'serviceName': _instanceNameOf(name),
    });
  }

  /// `_http._tcp` becomes `_http._tcp.local`, the PTR name DNS-SD publishes.
  static String _fqdnOf(String serviceType) {
    var name = serviceType;
    while (name.endsWith('.')) {
      name = name.substring(0, name.length - 1);
    }
    if (!name.toLowerCase().endsWith('.local')) name = '$name.local';
    return name;
  }

  /// `Desk Printer._http._tcp.local` becomes `Desk Printer`.
  String _instanceNameOf(String domainName) {
    final suffix = '.$_fqdn';
    if (domainName.toLowerCase().endsWith(suffix.toLowerCase())) {
      return domainName.substring(0, domainName.length - suffix.length);
    }
    return domainName;
  }

  static bool _validServiceType(String value) {
    if (value.isEmpty || value.length > 255) return false;
    if (value.contains(RegExp(r'\s')) || value.contains('/')) return false;
    return RegExp(r'^_[^.]+\.[^.]+$').hasMatch(value);
  }
}
