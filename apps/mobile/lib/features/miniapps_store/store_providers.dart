import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/network/connection_reset_web.dart'
    if (dart.library.io) '../../core/network/connection_reset_native.dart'
    as platform;
import 'miniapp_library.dart';
import 'store_api.dart';
import 'store_cache.dart';

/// The authenticated `/api/v1` store client, shared by every Mini App screen.
///
/// A route builds it once and hands it to the screen, so tests can override it
/// without a platform session and the screen never reaches for the provider
/// itself.
///
/// A transport failure drops the client's pooled sockets before the retry, so
/// a connection left half-open by a network switch is not reused until it times
/// out again.
final storeApiProvider = Provider<StoreApi>((ref) {
  final client = ref.read(clientProvider);
  return StoreApi(
    client.dio,
    onTransportFailure: () => platform.resetIdleConnections(client.dio),
  );
});

/// The last successful store listing, so the panel paints before the network
/// answers (ADR 041 §9).
final storeCatalogCacheProvider = Provider<StoreCatalogCache>(
  (ref) => StoreCatalogCache(),
);

/// The single per-device index (`miniapps/library.json`).
///
/// One instance for the process: the store, detail and library screens read and
/// write the same map, so an install, favorite or recent entry made on one
/// screen is visible on the next without two instances racing the file.
final miniAppLibraryProvider = Provider<MiniAppLibrary>(
  (ref) => MiniAppLibrary(),
);
