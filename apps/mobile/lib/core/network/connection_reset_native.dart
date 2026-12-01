import 'package:dio/dio.dart';
import 'package:dio/io.dart';

/// Drops the sockets the Dio client is keeping alive.
///
/// A phone that switches between Wi-Fi and mobile data, or sleeps, can keep a
/// half-open connection in the adapter's pool. The next request writes into it
/// and then waits for a response that never arrives. Replacing the adapter
/// makes the next request open a fresh socket; `force: false` closes only the
/// idle ones, so a request that is already in flight finishes on the old
/// adapter.
void resetIdleConnections(Dio dio) {
  final previous = dio.httpClientAdapter;
  dio.httpClientAdapter = IOHttpClientAdapter();
  if (previous is IOHttpClientAdapter) previous.close(force: false);
}
