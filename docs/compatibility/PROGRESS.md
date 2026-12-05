# WECHAT MINI PROGRAM RUNTIME — PROGRESS

> Phần A và D do `scripts/build-progress.mjs` sinh từ inventory JSON. Không sửa tay.
> Phần B và C do người/agent ghi và được giữ nguyên khi chạy lại.

## A. Tổng quan

<!-- GENERATED:A:START -->
Generated: 2026-12-05 — commit e61ea19

### Theo trạng thái

| Trạng thái | Số lượng |
| --- | --- |
| VERIFIED | 343 |
| IMPLEMENTED | 43 |
| PARTIAL | 22 |
| MISSING | 358 |
| BLOCKED | 55 |
| UNSUPPORTED | 41 |
| DEFERRED | 63 |
| VERSION_DEPENDENT | 0 |
| NOT_APPLICABLE | 3 |
| **Tổng** | **928** |

### Theo section

| Section | Tổng | VERIFIED | IMPLEMENTED | PARTIAL | MISSING | BLOCKED | UNSUPPORTED | DEFERRED | VERSION_DEPENDENT | NOT_APPLICABLE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0. Hàm toàn cục / framework | 59 | 49 | 0 | 0 | 5 | 2 | 0 | 2 | 0 | 1 |
| 1. Cơ bản | 117 | 76 | 6 | 21 | 0 | 5 | 6 | 3 | 0 | 0 |
| 2. Route | 49 | 11 | 0 | 0 | 0 | 5 | 8 | 25 | 0 | 0 |
| 3. Giao diện | 98 | 60 | 0 | 0 | 0 | 33 | 5 | 0 | 0 | 0 |
| 4. Mạng | 71 | 20 | 37 | 1 | 13 | 0 | 0 | 0 | 0 | 0 |
| 5. Thanh toán | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 14 | 0 | 0 |
| 6. Storage & Analytics | 39 | 16 | 0 | 0 | 14 | 9 | 0 | 0 | 0 | 0 |
| 7. Canvas | 67 | 67 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 8. Media | 139 | 14 | 0 | 0 | 125 | 0 | 0 | 0 | 0 | 0 |
| 9. Vị trí & File | 67 | 1 | 0 | 0 | 66 | 0 | 0 | 0 | 0 | 0 |
| 10. Open API | 47 | 4 | 0 | 0 | 5 | 0 | 20 | 17 | 0 | 1 |
| 11. Thiết bị | 128 | 6 | 0 | 0 | 122 | 0 | 0 | 0 | 0 | 0 |
| 12. WXML & Third-party | 33 | 19 | 0 | 0 | 8 | 1 | 2 | 2 | 0 | 1 |

### Theo planPhase

| planPhase | Tổng | VERIFIED | IMPLEMENTED | PARTIAL | MISSING | BLOCKED | UNSUPPORTED | DEFERRED | VERSION_DEPENDENT | NOT_APPLICABLE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PHASE 1 | 59 | 49 | 0 | 0 | 5 | 2 | 0 | 2 | 0 | 1 |
| PHASE 2 | 117 | 76 | 6 | 21 | 0 | 5 | 6 | 3 | 0 | 0 |
| PHASE 3 | 147 | 71 | 0 | 0 | 0 | 38 | 13 | 25 | 0 | 0 |
| PHASE 4 | 165 | 36 | 37 | 1 | 82 | 9 | 0 | 0 | 0 | 0 |
| PHASE 5 | 87 | 86 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| PHASE 6 | 151 | 15 | 0 | 0 | 136 | 0 | 0 | 0 | 0 | 0 |
| PHASE 7 | 128 | 6 | 0 | 0 | 122 | 0 | 0 | 0 | 0 | 0 |
| PHASE 8 | 60 | 4 | 0 | 0 | 13 | 0 | 22 | 19 | 0 | 2 |
| PAYMENT | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 14 | 0 | 0 |

### Entry chưa có trạng thái cuối (`MISSING`) theo planPhase

<details><summary>PHASE 1: 5 MISSING</summary>

- `requirePlugin`
- `requirePlugin.async`
- `onShareAppMessage`
- `moved`
- `getTabBar`

</details>

<details><summary>PHASE 4: 82 MISSING</summary>

- `wx.stopLocalServiceDiscovery`
- `wx.startLocalServiceDiscovery`
- `wx.onLocalServiceResolveFail`
- `wx.onLocalServiceLost`
- `wx.onLocalServiceFound`
- `wx.onLocalServiceDiscoveryStop`
- `wx.offLocalServiceResolveFail`
- `wx.offLocalServiceLost`
- `wx.offLocalServiceFound`
- `wx.offLocalServiceDiscoveryStop`
- `TCPSocket.bindWifi`
- `TCPSocket.offBindWifi`
- `TCPSocket.onBindWifi`
- `wx.createCacheManager`
- `CacheManager.addRule`
- `CacheManager.addRules`
- `CacheManager.clearCaches`
- `CacheManager.clearRules`
- `CacheManager.deleteCache`
- `CacheManager.deleteCaches`
- `CacheManager.deleteRule`
- `CacheManager.deleteRules`
- `CacheManager.match`
- `CacheManager.off`
- `CacheManager.on`
- `CacheManager.start`
- `CacheManager.stop`
- `wx.getFileSystemManager`
- `wx.saveFile`
- `wx.getSavedFileList`
- `wx.getSavedFileInfo`
- `wx.removeSavedFile`
- `wx.getFileInfo`
- `wx.openDocument`
- `wx.saveFileToDisk`
- `FileSystemManager.access`
- `FileSystemManager.accessSync`
- `FileSystemManager.appendFile`
- `FileSystemManager.appendFileSync`
- `FileSystemManager.close`
- `FileSystemManager.closeSync`
- `FileSystemManager.copyFile`
- `FileSystemManager.copyFileSync`
- `FileSystemManager.fstat`
- `FileSystemManager.fstatSync`
- `FileSystemManager.ftruncate`
- `FileSystemManager.ftruncateSync`
- `FileSystemManager.getFileInfo`
- `FileSystemManager.getSavedFileList`
- `FileSystemManager.mkdir`
- `FileSystemManager.mkdirSync`
- `FileSystemManager.open`
- `FileSystemManager.openSync`
- `FileSystemManager.read`
- `FileSystemManager.readSync`
- `FileSystemManager.readCompressedFile`
- `FileSystemManager.readCompressedFileSync`
- `FileSystemManager.readdir`
- `FileSystemManager.readdirSync`
- `FileSystemManager.readFile`
- `FileSystemManager.readFileSync`
- `FileSystemManager.readZipEntry`
- `FileSystemManager.removeSavedFile`
- `FileSystemManager.rename`
- `FileSystemManager.renameSync`
- `FileSystemManager.rmdir`
- `FileSystemManager.rmdirSync`
- `FileSystemManager.saveFile`
- `FileSystemManager.saveFileSync`
- `FileSystemManager.stat`
- `FileSystemManager.statSync`
- `FileSystemManager.truncate`
- `FileSystemManager.truncateSync`
- `FileSystemManager.unlink`
- `FileSystemManager.unlinkSync`
- `FileSystemManager.unzip`
- `FileSystemManager.write`
- `FileSystemManager.writeFile`
- `FileSystemManager.writeFileSync`
- `FileSystemManager.writeSync`
- `Stats.isDirectory`
- `Stats.isFile`

</details>

<details><summary>PHASE 6: 136 MISSING</summary>

- `MapContext.addArc`
- `MapContext.addCustomLayer`
- `MapContext.addGroundOverlay`
- `MapContext.addMarkers`
- `MapContext.addVisualLayer`
- `MapContext.eraseLines`
- `MapContext.executeVisualLayerCommand`
- `MapContext.fromScreenLocation`
- `MapContext.initMarkerCluster`
- `MapContext.moveAlong`
- `MapContext.on`
- `MapContext.openMapApp`
- `MapContext.removeArc`
- `MapContext.removeCustomLayer`
- `MapContext.removeGroundOverlay`
- `MapContext.removeMarkers`
- `MapContext.removeVisualLayer`
- `MapContext.setBoundary`
- `MapContext.setLocMarkerIcon`
- `MapContext.toScreenLocation`
- `MapContext.updateGroundOverlay`
- `wx.saveImageToPhotosAlbum`
- `wx.previewMedia`
- `wx.previewImage`
- `wx.getImageInfo`
- `wx.editImage`
- `wx.cropImage`
- `wx.compressImage`
- `wx.chooseMessageFile`
- `wx.saveVideoToPhotosAlbum`
- `wx.saveMediaToPhotosAlbum`
- `wx.openVideoEditor`
- `wx.getVideoInfo`
- `wx.createVideoContext`
- `wx.compressVideo`
- `wx.chooseVideo`
- `wx.checkDeviceSupportHevc`
- `VideoContext.exitBackgroundPlayback`
- `VideoContext.exitCasting`
- `VideoContext.exitFullScreen`
- `VideoContext.exitPictureInPicture`
- `VideoContext.hideStatusBar`
- `VideoContext.pause`
- `VideoContext.play`
- `VideoContext.playbackRate`
- `VideoContext.reconnectCasting`
- `VideoContext.requestBackgroundPlayback`
- `VideoContext.requestFullScreen`
- `VideoContext.seek`
- `VideoContext.sendDanmu`
- `VideoContext.showStatusBar`
- `VideoContext.startCasting`
- `VideoContext.stop`
- `VideoContext.switchCasting`
- `wx.stopVoice`
- `wx.setInnerAudioOption`
- `wx.playVoice`
- `wx.pauseVoice`
- `wx.getAvailableAudioSources`
- `wx.createWebAudioContext`
- `wx.createMediaAudioPlayer`
- `wx.createInnerAudioContext`
- `wx.createAudioContext`
- `AudioBuffer.copyFromChannel`
- `AudioBuffer.copyToChannel`
- `AudioBuffer.getChannelData`
- `AudioContext.pause`
- `AudioContext.play`
- `AudioContext.seek`
- `AudioContext.setSrc`
- `BufferSourceNode.connect`
- `BufferSourceNode.disconnect`
- `BufferSourceNode.start`
- `BufferSourceNode.stop`
- `InnerAudioContext.destroy`
- `InnerAudioContext.offCanplay`
- `InnerAudioContext.offEnded`
- `InnerAudioContext.offError`
- `InnerAudioContext.offPause`
- `InnerAudioContext.offPlay`
- `InnerAudioContext.offSeeked`
- `InnerAudioContext.offSeeking`
- `InnerAudioContext.offStop`
- `InnerAudioContext.offTimeUpdate`
- `InnerAudioContext.offWaiting`
- `InnerAudioContext.onCanplay`
- `InnerAudioContext.onEnded`
- `InnerAudioContext.onError`
- `InnerAudioContext.onPause`
- `InnerAudioContext.onPlay`
- `InnerAudioContext.onSeeked`
- `InnerAudioContext.onSeeking`
- `InnerAudioContext.onStop`
- `InnerAudioContext.onTimeUpdate`
- `InnerAudioContext.onWaiting`
- `InnerAudioContext.pause`
- `InnerAudioContext.play`
- `InnerAudioContext.seek`
- `InnerAudioContext.stop`
- `wx.getBackgroundAudioManager`
- `wx.getRecorderManager`
- `wx.createLivePlayerContext`
- `wx.createLivePusherContext`
- `wx.createVideoDecoder`
- `wx.createMediaContainer`
- `wx.createMediaRecorder`
- `wx.createVoIPChat`
- `wx.joinVoIPChat`
- `wx.startRecord`
- `wx.stopRecord`
- `wx.createRealtimeAudio`
- `RecorderManager.start`
- `RecorderManager.pause`
- `RecorderManager.resume`
- `RecorderManager.stop`
- `RecorderManager.onFrameRecorded`
- `RecorderManager.onStart`
- `RecorderManager.onStop`
- `BackgroundAudioManager.play`
- `BackgroundAudioManager.pause`
- `BackgroundAudioManager.stop`
- `BackgroundAudioManager.seek`
- `CameraContext.startRecord`
- `CameraContext.stopRecord`
- `CameraContext.onCameraFrame`
- `wx.stopLocationUpdate`
- `wx.startLocationUpdateBackground`
- `wx.startLocationUpdate`
- `wx.openLocation`
- `wx.onLocationChangeError`
- `wx.onLocationChange`
- `wx.offLocationChangeError`
- `wx.offLocationChange`
- `wx.getFuzzyLocation`
- `wx.choosePoi`
- `wx.chooseLocation`

</details>

<details><summary>PHASE 7: 122 MISSING</summary>

- `wx.stopBluetoothDevicesDiscovery`
- `wx.startBluetoothDevicesDiscovery`
- `wx.openBluetoothAdapter`
- `wx.onBluetoothDeviceFound`
- `wx.onBluetoothAdapterStateChange`
- `wx.offBluetoothDeviceFound`
- `wx.offBluetoothAdapterStateChange`
- `wx.getConnectedBluetoothDevices`
- `wx.getBluetoothDevices`
- `wx.getBluetoothAdapterState`
- `wx.closeBluetoothAdapter`
- `wx.writeBLECharacteristicValue`
- `wx.setBLEMTU`
- `wx.readBLECharacteristicValue`
- `wx.onBLEMTUChange`
- `wx.onBLEConnectionStateChange`
- `wx.onBLECharacteristicValueChange`
- `wx.offBLEMTUChange`
- `wx.offBLEConnectionStateChange`
- `wx.offBLECharacteristicValueChange`
- `wx.notifyBLECharacteristicValueChange`
- `wx.getBLEMTU`
- `wx.getBLEDeviceServices`
- `wx.getBLEDeviceRSSI`
- `wx.getBLEDeviceCharacteristics`
- `wx.createBLEConnection`
- `wx.closeBLEConnection`
- `wx.makeBluetoothPair`
- `wx.isBluetoothDevicePaired`
- `wx.createBLEPeripheralServer`
- `wx.stopBeaconDiscovery`
- `wx.startBeaconDiscovery`
- `wx.onBeaconUpdate`
- `wx.onBeaconServiceChange`
- `wx.offBeaconUpdate`
- `wx.offBeaconServiceChange`
- `wx.getBeacons`
- `wx.removeSecureElementPass`
- `wx.rechargeTransitCard`
- `wx.issueTransitCard`
- `wx.getTransitCardList`
- `wx.getTransitCardInfo`
- `wx.getSecureElementPasses`
- `wx.getNFCAdapter`
- `IsoDep.connect`
- `IsoDep.close`
- `IsoDep.transceive`
- `IsoDep.getHistoricalBytes`
- `IsoDep.isConnected`
- `IsoDep.setTimeout`
- `wx.stopWifi`
- `wx.startWifi`
- `wx.setWifiList`
- `wx.onWifiConnectedWithPartialInfo`
- `wx.onWifiConnected`
- `wx.onGetWifiList`
- `wx.offWifiConnectedWithPartialInfo`
- `wx.offWifiConnected`
- `wx.offGetWifiList`
- `wx.getWifiList`
- `wx.getConnectedWifi`
- `wx.connectWifi`
- `wx.addPhoneRepeatCalendar`
- `wx.addPhoneCalendar`
- `wx.chooseContact`
- `wx.addPhoneContact`
- `wx.checkIsOpenAccessibility`
- `wx.onBatteryInfoChange`
- `wx.offBatteryInfoChange`
- `wx.stopHCE`
- `wx.startHCE`
- `wx.sendHCEMessage`
- `wx.onHCEMessage`
- `wx.offHCEMessage`
- `wx.getHCEState`
- `wx.onNetworkWeakChange`
- `wx.onNetworkStatusChange`
- `wx.offNetworkWeakChange`
- `wx.offNetworkStatusChange`
- `wx.getLocalIPAddress`
- `wx.getRandomValues`
- `wx.setVisualEffectOnCapture`
- `wx.setScreenBrightness`
- `wx.setKeepScreenOn`
- `wx.onUserCaptureScreen`
- `wx.onScreenRecordingStateChanged`
- `wx.onGeneratePoster`
- `wx.offUserCaptureScreen`
- `wx.offScreenRecordingStateChanged`
- `wx.offGeneratePoster`
- `wx.getScreenRecordingState`
- `wx.getScreenBrightness`
- `wx.onKeyUp`
- `wx.onKeyDown`
- `wx.onKeyboardHeightChange`
- `wx.offKeyUp`
- `wx.offKeyDown`
- `wx.offKeyboardHeightChange`
- `wx.hideKeyboard`
- `wx.getSelectedTextRange`
- `wx.makePhoneCall`
- `wx.stopAccelerometer`
- `wx.startAccelerometer`
- `wx.onAccelerometerChange`
- `wx.offAccelerometerChange`
- `wx.stopCompass`
- `wx.startCompass`
- `wx.onCompassChange`
- `wx.offCompassChange`
- `wx.stopDeviceMotionListening`
- `wx.startDeviceMotionListening`
- `wx.onDeviceMotionChange`
- `wx.offDeviceMotionChange`
- `wx.stopGyroscope`
- `wx.startGyroscope`
- `wx.onGyroscopeChange`
- `wx.offGyroscopeChange`
- `wx.sendSms`
- `wx.vibrateShort`
- `wx.vibrateLong`
- `wx.onMemoryWarning`
- `wx.offMemoryWarning`

</details>

<details><summary>PHASE 8: 13 MISSING</summary>

- `wx.pluginLogin`
- `wx.openSetting`
- `wx.startSoterAuthentication`
- `wx.checkIsSupportSoterAuthentication`
- `wx.checkIsSoterEnrolledInDevice`
- `wx.getExtConfigSync`
- `wx.getExtConfig`
- `wx.createWorker`
- `Worker.postMessage`
- `Worker.onMessage`
- `Worker.terminate`
- `wx.createVKSession`
- `wx.createInferenceSession`

</details>

<!-- GENERATED:A:END -->

## B. Nhật ký slice

| Ngày | Commit | Slice | planPhase | Chuyển trạng thái | Test đã chạy | Limitation |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-05 | không rõ | PHASE 4 slice: Upload/DownloadTask header và off-progress - `onProgressUpdate`/`offProgressUpdate` chuyển sang danh sách listener (gọi `off` không tham số gỡ hết, gọi trùng không thêm hai lần); `onHeadersReceived`/`offHeadersReceived` có trên UploadTask, DownloadTask và RequestTask; api-host truyền `onHeaders` xuống adapter chuyển file và phát `headersReceived` trước progress/body; test giả lập adapter xác nhận thứ tự event | PHASE 4 | MISSING → VERIFIED 6 | `pnpm typecheck`; `pnpm --filter @qchat/miniapp-service-runtime test` (197 pass); `pnpm docs:compat`; `pnpm check:miniapp` | Header chỉ đến khi adapter chuyển file báo; thiết bị chưa có cầu nối upload/download riêng nên các API này mới chứng minh hành vi ở Node, chưa chạy trên máy thật |
| 2026-12-05 | không rõ | PHASE 4 slice: TCP/UDP - `wx.createTCPSocket`/`wx.createUDPSocket` trả task thật (`t.`/`p.`) với `connect`/`write`/`close`, `on/off Connect`/`Message`/`Error`/`Close`; UDP có `bind`/`connect`/`send`/`write`/`setTTL`/`close` và `on/off Listening`; dữ liệu nhị phân qua bridge là base64 rồi đổi thành `ArrayBuffer`; api-host nhận adapter `tcp`/`udp`, thiết bị mở `Socket`/`RawDatagramSocket` thật qua `MiniAppTcpClient`/`MiniAppUdpClient`, không dùng WebView | PHASE 4 | MISSING → IMPLEMENTED 26, MISSING → PARTIAL 1 | `pnpm typecheck`; `pnpm --filter @qchat/miniapp-service-runtime test` (196 pass); `flutter analyze --no-pub`; `flutter test test/miniapp_service_host_test.dart` (39 pass) | Cầu nối Dart mới chạy bằng loopback test, chưa chạy trên máy thật nên để `IMPLEMENTED`; `UDPSocket.bind` xin cổng 0 trả 0 và cổng thật đến qua `onListening` (`PARTIAL`); `TCPSocket.bindWifi`/`onBindWifi`/`offBindWifi` (Android) vẫn `MISSING` |
| 2026-12-05 | không rõ | PHASE 4 triage: analytics và background fetch - `wx.reportEvent`, `wx.reportAnalytics`, `wx.reportMonitor`, `wx.getExptInfoSync`, `wx.getCommonConfig` cần backend phân tích/remote config của WeChat; `wx.setBackgroundFetchToken`, `wx.getBackgroundFetchToken`, `wx.onBackgroundFetchData`, `wx.getBackgroundFetchData` cần dịch vụ fetch nền của QChat cùng lịch chạy nền Android/iOS. Không thêm handler giả, không trả success rỗng | PHASE 4 | MISSING → BLOCKED 9 | `pnpm docs:compat`; `pnpm check:miniapp` | BLOCKED `EXTERNAL_SERVICE_REQUIRED` với `blockerReason`/`unblockCondition`; mở lại khi có endpoint analytics/remote config và dịch vụ background fetch của QChat |
| 2026-12-05 | không rõ | PHASE 4 slice: RequestTask - `wx.request` trả task thật (`r…`) với `abort`, `onHeadersReceived`/`offHeadersReceived`, `onChunkReceived`/`offChunkReceived`; api-host đăng ký task, phát header/chunk, abort đặt `cancelled` và trả `API_CANCELLED`; thiết bị dùng `MiniAppNetworkClient` (dart:io) chứ không `fetch()` của WebView, áp cùng chính sách HTTPS, header cấm, timeout 1-60000 ms và trần 10 MiB; chunk base64 qua bridge chỉ khi `enableChunked`; host tách `host.request` khỏi hàng lệnh để mạng dài không chặn timer/task event, và abort trả lời đúng call gốc | PHASE 4 | MISSING → IMPLEMENTED 5 | `pnpm test:miniapp` (753 pass: contracts 76, compiler 152, service 193, view-runtime 123, view-web 75, device-host 71, harness 63); `pnpm typecheck`; `flutter analyze --no-pub`; `flutter test test/miniapp_service_host_test.dart` (34 pass) | Cầu nối Dart mới chạy bằng loopback test, chưa chạy trên máy thật nên để `IMPLEMENTED`; header/chunk chỉ có khi host trả; tab bridge là base64 nên chunk lớn bị giới hạn message |
| 2026-12-05 | không rõ | PHASE 4 slice: sáu API socket toàn cục cũ - `wx.sendSocketMessage`, `wx.onSocketOpen`/`onSocketMessage`/`onSocketError`/`onSocketClose`, `wx.closeSocket` dùng `SocketTask` gần nhất do `wx.connectSocket` tạo, giữ đúng ngữ nghĩa deprecated; gọi khi chưa có socket bị reject `API_INVALID_ARGUMENT`, on/off thêm gỡ listener thật, không mở kết nối giả | PHASE 4 | MISSING → IMPLEMENTED 6 | `pnpm test:miniapp` (753 pass: contracts 76, compiler 152, service 193, view-runtime 123, view-web 75, device-host 71, harness 63); `pnpm typecheck` | Đường socket thiết bị (`MiniAppSocketClient`) chạy bằng loopback test nhưng chưa chạy trên máy thật; API đã deprecated ở WeChat nên chỉ giữ cho code cũ |
| 2026-12-05 | không rõ | PHASE 4 slice: `wx.createBufferURL`/`wx.revokeBufferURL` - trả data URL thật với MIME dò từ magic bytes (PNG/JPEG/GIF/WebP, còn lại `application/octet-stream`) để image/media nạp trực tiếp; `revokeBufferURL` kiểm tra tham số và không làm gì vì data URL không giữ tài nguyên host; thêm registry entry và lỗi `API_INVALID_ARGUMENT` | PHASE 4 | MISSING → VERIFIED 2 | `pnpm test:miniapp` (753 pass: contracts 76, compiler 152, service 193, view-runtime 123, view-web 75, device-host 71, harness 63); `pnpm typecheck`; `pnpm docs:compat`; `pnpm check:miniapp` | Chuỗi data URL nằm trong bộ nhớ engine, không có bộ nhớ native riêng để thu hồi; ảnh rất lớn sẽ tốn RAM của engine |
| 2026-12-05 | không rõ | PHASE 2 slice: cầu nối host cho settings và audio interruption - `wx.openAppAuthorizeSetting`/`wx.openSystemBluetoothSetting` đi qua `MethodChannel('qchat/miniapp/system')`; Android mở trang quyền app và `Settings.ACTION_BLUETOOTH_SETTINGS`, iOS mở `UIApplication.openSettingsURLString` và trả `API_UNSUPPORTED` cho Bluetooth vì iOS không có URL công khai; thiếu cầu nối trả `API_UNSUPPORTED`, hệ thống từ chối trả `API_FAILED`; `wx.onAudioInterruptionBegin`/`End` + `off` nhận luồng `interruptionEventStream` của `audio_session` qua lệnh `audioInterruption` ở device host | PHASE 2 | MISSING → IMPLEMENTED 6 | `pnpm test:miniapp` (747 pass: contracts 76, compiler 152, service 188, view-runtime 123, view-web 75, device-host 70, harness 63); `pnpm typecheck`; `flutter analyze --no-pub` | Kotlin/Swift/Dart đã viết nhưng chưa chạy trên máy thật nên để `IMPLEMENTED`, chưa `VERIFIED`; iOS không có màn hình Bluetooth công khai |
| 2026-12-05 | không rõ | PHASE 2 slice + đóng phase: `wx.onLazyLoadError`/`offLazyLoadError` giữ listener và hook `__qchatLazyLoadError` thật nhưng cả gói được cài sẵn nên không có lazy loader phát sự kiện (`PARTIAL`); `wx.preloadWebview` xác nhận trạng thái một WebView dùng chung (`PARTIAL`); `wx.reportPerformance` chuyển `BLOCKED` `EXTERNAL_SERVICE_REQUIRED`; `wx.preDownloadSubpackage`/`PreDownloadSubpackageTask.onProgressUpdate` chuyển `DEFERRED`; viết `PHASE-2-REPORT.md` và đánh dấu **PHASE 2 = CLOSED** | PHASE 2 | MISSING → PARTIAL 3, BLOCKED 1, DEFERRED 2 | `pnpm docs:compat`; `pnpm test:miniapp`; `pnpm check:miniapp` | PHASE 2 còn 5 BLOCKED (2 Skyline info, preloadSkylineView, reportPerformance, getLatestUserKey), 6 UNSUPPORTED và 3 DEFERRED; chưa xác minh trên thiết bị |
| 2026-12-05 | không rõ | PHASE 3 slice + đóng phase: phân loại `wx.restartMiniProgram` là `BLOCKED` `PLATFORM_LIMITATION` vì restart phải dispose rồi dựng lại cả service engine và WebView, trong khi host chỉ chạy một phiên và đóng engine khi dispose; không thêm handler giả hay dùng `reLaunch` thay thế; viết `PHASE-3-REPORT.md` và đánh dấu **PHASE 3 = CLOSED** | PHASE 3 | MISSING → BLOCKED 1 | `pnpm docs:compat`; `pnpm check:miniapp` | PHASE 3 còn 38 BLOCKED `PLATFORM_LIMITATION` (26 Skyline/worklet/custom route, 10 cửa sổ/PiP/capsule, 1 font dựng sẵn, 1 restart), 13 UNSUPPORTED và 25 DEFERRED; chưa xác minh trên thiết bị |
| 2026-12-05 | không rõ | PHASE 5 slice + đóng phase: `wx.createMediaQueryObserver` và instance `createMediaQueryObserver` đọc kích thước thật từ `wx.getWindowInfo` (fallback `wx.getSystemInfoSync`), hỗ trợ `minWidth`/`maxWidth`/`minHeight`/`maxHeight`/`width`/`height`/`orientation`, nhận `onResize` từ View Runtime và chỉ phát callback khi `matches` đổi, `disconnect()` gỡ observer đúng cách; viết `PHASE-5-REPORT.md` và đánh dấu **PHASE 5 = CLOSED** | PHASE 5 | PARTIAL → VERIFIED 2 | `pnpm test:miniapp` (740 pass: contracts 76, compiler 152, service 182, view-runtime 123, view-web 75, device-host 69, harness 63); `pnpm typecheck`; `pnpm check:miniapp` | PHASE 5 còn 1 BLOCKED: `NodesRef.ref` `PLATFORM_LIMITATION` (chỉ có nghĩa trong worklet Skyline); bằng chứng pixel/GPU trên máy thật vẫn `HARDWARE_REQUIRED`; chưa xác minh trên thiết bị |
| 2026-12-05 | không rõ | PHASE 2 triage: API chỉ thuộc client WeChat - `wx.updateWeChatApp` trả Promise bị reject và gọi `fail`/`complete` với `API_UNSUPPORTED` (QChat không phải client WeChat); `wx.getPluginUpdateManager` ném `API_UNSUPPORTED` vì QChat không có plugin marketplace nên ba sự kiện `PluginUpdateManager.*` không có nguồn; `wx.postMessageToReferrerPage` ném `API_UNSUPPORTED` vì QChat không có referrer page (không hỗ trợ `wx.navigateToMiniProgram`); thêm registry entry Unsupported, không thêm handler giả hay success rỗng | PHASE 2 | MISSING → UNSUPPORTED 6 | `pnpm test:miniapp` (739 pass: contracts 76, compiler 152, service 181, view-runtime 123, view-web 75, device-host 69, harness 63) | Cần client WeChat, plugin marketplace của WeChat và một Mini Program khác mở QChat để có referrer page; chưa xác minh trên thiết bị |
| 2026-12-05 | không rõ | PHASE 2 slice: `wx.env` - thêm `wx.env.USER_DATA_PATH` trả đúng hằng số `wxfile://usr` mà WeChat dùng, để code ghép đường dẫn chạy đúng; `wx.getFileSystemManager` vẫn `API_UNSUPPORTED` nên chưa đọc/ghi được thư mục này | PHASE 2 | MISSING → PARTIAL 1 | `pnpm test:miniapp` (738 pass: contracts 76, compiler 152, service 180, view-runtime 123, view-web 75, device-host 69, harness 63) | Đường dẫn đúng nhưng chưa có file system bridge; chưa xác minh trên thiết bị |
| 2026-12-05 | không rõ | PHASE 2 slice: `wx.getApiCategory` / `wx.onApiCategoryChange` / `wx.offApiCategoryChange` - QChat chỉ có một context standalone nên `getApiCategory` trả `"default"`; on/off lưu và gỡ listener thật (bỏ trùng, `off()` xoá hết), nhưng không có context browse-only/embedded/native-functionalized/chat-tool để đổi category nên sự kiện không phát; không thêm bridge hay handler giả | PHASE 2 | MISSING → VERIFIED 1, MISSING → PARTIAL 2 | `pnpm test:miniapp` (737 pass: contracts 76, compiler 152, service 179, view-runtime 123, view-web 75, device-host 69, harness 63) | QChat chỉ có category `default`; listener đổi category không bao giờ chạy; chưa xác minh trên thiết bị |
| 2026-12-05 | không rõ | PHASE 2 slice: `wx.getUserCryptoManager` - service trả một singleton; `getRandomValues` kiểm tra `length` 1-262144 rồi gửi `qchat.cryptoRandom`; device host phát `view.command` tag `system` command `randomValues`; view-web lấy byte từ `crypto.getRandomValues`, mã hoá base64 trả về, service giải mã thành `ArrayBuffer` đúng độ dài; WebView thiếu `crypto` trả `API_UNSUPPORTED`; `getLatestUserKey` gọi fail `API_UNSUPPORTED` vì cần dịch vụ user encryptkey của WeChat | PHASE 2 | MISSING → PARTIAL 2, MISSING → BLOCKED 1 | `pnpm test:miniapp` (736 pass: contracts 76, compiler 152, service 178, view-runtime 123, view-web 75, device-host 69, harness 63) | WeChat cho tối đa 1048576 byte nhưng reply view command giới hạn 512 KiB và base64 làm phình dữ liệu nên QChat chỉ nhận 1-262144 byte; `getLatestUserKey` BLOCKED `EXTERNAL_SERVICE_REQUIRED`; chưa xác minh trên thiết bị |
| 2026-12-05 | không rõ | PHASE 2 slice: `wx.preloadAssets` - service kiểm tra `data` là mảng không rỗng rồi gửi `{ data }`; device host kiểm tra từng mục (`type` font/image, `src` 1-65536 ký tự, 1-50 mục, tổng 400 KiB) và phát `view.command` tag `system` command `preloadAssets`; view-web nạp ảnh bằng thẻ `<img>` không gắn cây trang (đường dẫn `/x` thành `./x`), nạp font bằng `FontFace.load()` với family nội bộ và cố ý không thêm vào `document.fonts`, dừng ở tài nguyên lỗi đầu tiên; WebView thiếu `FontFace` trả `API_UNSUPPORTED` | PHASE 2 | MISSING → PARTIAL 1 | `pnpm test:miniapp` (733 pass: contracts 76, compiler 152, service 177, view-runtime 123, view-web 74, device-host 68, harness 63) | QChat không chứng minh được WebView giữ cache; cầu nối giới hạn 1-50 mục, mỗi `src` tối đa 65536 ký tự và tổng 400 KiB; font preload không đăng ký family; chưa xác minh trên thiết bị |
| 2026-12-05 | không rõ | PHASE 2 slice: `wx.getDeviceBenchmarkInfo` - thêm lời gọi callback/Promise ở service, host đọc `systemInfo.benchmarkLevel` (kẹp 1-50) và `systemInfo.modelLevel` (1/2/3), trả đúng giá trị "không rõ" -1/0 khi host không có dữ liệu; không bịa điểm benchmark | PHASE 2 | MISSING → PARTIAL 1 | `pnpm test:miniapp` (730 pass: contracts 76, compiler 152, service 176, view-runtime 123, view-web 73, device-host 67, harness 63) | QChat không có cơ sở dữ liệu benchmark của WeChat nên chỉ trả số host đo; `systemInfo` của app mobile hiện chưa có hai trường này nên mặc định là -1/0; chưa xác minh trên thiết bị |
| 2026-12-05 | không rõ | PHASE 5 slice: `TextNode.getBoxesForRange` - node text lấy từ `SelectorQuery.select(...).node()` (query thêm `id`), `getBoxesForRange(start, end, cb)` gửi `qchat.text` tới view; view-web đo bằng DOM `Range` thật, gộp các rect cùng dòng thành một hộp mỗi dòng, trả toạ độ viewport; offset sai hoặc ngoài văn bản trả `VIEW_TEXT_RANGE_INVALID`, WebView thiếu `Range` trả `VIEW_TARGET_UNSUPPORTED`; API Skyline-only nhưng QChat đo layout WebView thật thay vì bịa hình học | PHASE 5 | MISSING → VERIFIED 1 | `pnpm test:miniapp` (728 pass: contracts 76, compiler 152, service 175, view-runtime 123, view-web 73, device-host 66, harness 63) | Chưa xác minh trên thiết bị; node phải là `<text>` có id, offset UTF-16 trên các text node con theo thứ tự tài liệu, hộp theo toạ độ viewport; `getBoxesForRange` trả thêm Promise (QChat thêm) để lỗi bridge không bị báo thành mảng rỗng |
| 2026-12-05 | không rõ | PHASE 5 slice: offscreen canvas - `wx.createOffscreenCanvas({ type: "2d", width, height })` giữ handle service, mọi message `qchat.canvas` mang thêm `offscreen` + kích thước; view-web giữ canvas tách rời theo target, view-runtime `window.__qchatOffscreenCanvas` dựng canvas và chạy cùng command draw/export/read/write/image/resize; `OffscreenCanvas.getContext("2d")` trả context thật, `createImage` dùng chung đường ảnh; `webgl` và kích thước sai bị từ chối | PHASE 5 | MISSING → VERIFIED 3 | `pnpm test:miniapp` (725 pass: contracts 76, compiler 152, service 174, view-runtime 123, view-web 72, device-host 65, harness 63) | Chưa xác minh trên thiết bị; chỉ type 2d, canvas tách rời sống trong bộ nhớ view client của phiên trang chứ không phải canvas off-main-thread native, kích thước tối đa 16384 |
| 2026-12-05 | không rõ | PHASE 5 slice: `Canvas.createImageData` - dựng `ImageData` thật ở service (nhận `(width, height)` và `(data, width, height)`, data phải đúng `width*height*4` byte); `ctx.putImageData` đẩy buffer base64 vào action queue để view dựng lại `ImageData` và vẽ, giữ nguyên dirty rectangle; `getImageData` vẫn không hỗ trợ | PHASE 5 | MISSING → VERIFIED 1 | `pnpm test:miniapp` (721 pass: contracts 76, compiler 152, service 173, view-runtime 122, view-web 71, device-host 64, harness 63) | Chưa xác minh trên thiết bị; buffer base64 nên ảnh lớn hơn giới hạn message không gửi một lần được, `getImageData` là API đồng bộ chỉ WebView giữ bitmap |
| 2026-12-05 | không rõ | PHASE 5 slice: `Canvas.createImage` - trả handle ảnh ở service; gán `src` gửi `qchat.canvas` command `image` để WebView nạp ảnh thật rồi trả `{ width, height, src }`; `onload` chạy bất đồng bộ với kích thước thật, `onerror` nhận mã lỗi host, `drawImage(handle, ...)` gửi chuỗi `src`; WebView thiếu `Image` trả `CANVAS_UNSUPPORTED_METHOD` | PHASE 5 | MISSING → VERIFIED 1 | `pnpm test:miniapp` (718 pass: contracts 76, compiler 152, service 172, view-runtime 121, view-web 71, device-host 63, harness 63) | Chưa xác minh trên thiết bị; service không giải mã ảnh, chỉ biết width/height do WebView báo, `onload` bất đồng bộ, `drawImage` dùng `src` chứ không có pixel |
| 2026-12-04 | không rõ | PHASE 5 slice: legacy canvas image data - `wx.canvasGetImageData`/`wx.canvasPutImageData` đi qua bridge tới view (command `read`/`write`), pixel mã hoá base64, service trả `Uint8ClampedArray` và kiểm tra đúng `width*height*4` byte; view dùng `getImageData`/`putImageData` thật hoặc trả `CANVAS_UNSUPPORTED_METHOD` | PHASE 5 | MISSING → VERIFIED 2 | `pnpm test:miniapp` (715 pass: contracts 76, compiler 152, service 171, view-runtime 120, view-web 71, device-host 62, harness 63) | Chưa xác minh trên thiết bị; chỉ canvas legacy, buffer phải khớp kích thước, pixel đi base64 qua bridge |\n| 2026-12-04 | không rõ | PHASE 5 slice: `SelectorQuery.selectNode` - giữ làm bí danh cũ của `SelectorQuery.select` (tên trước base library 1.4), dựng cùng `NodesRef` và gửi cùng message `qchat.query`; không thêm đường query thứ hai | PHASE 5 | MISSING → VERIFIED 1 | `pnpm test:miniapp` (712 pass: contracts 76, compiler 152, service 170, view-runtime 119, view-web 71, device-host 61, harness 63) | Chưa xác minh trên thiết bị; tài liệu WeChat hiện tại chỉ còn `select` nên chỉ giữ để trang cũ chạy đúng |\n| 2026-12-04 | không rõ | PHASE 5 slice: Path2D - `Path2D` và `Canvas.createPath2D` ghi lệnh path ở service (`moveTo`, `lineTo`, `arc`, `arcTo`, `rect`, `ellipse`, `bezierCurveTo`, `quadraticCurveTo`, `closePath`, `addPath`); `fill`/`stroke`/`clip` nhận Path2D và gửi action `fillPath`/`strokePath`/`clipPath` kèm ops, view-runtime phát lại bằng `Path2D` thật của WebView; SVG path data và path lạ bị từ chối | PHASE 5 | MISSING → VERIFIED 11 | `pnpm test:miniapp` (711 pass: contracts 76, compiler 152, service 169, view-runtime 119, view-web 71, device-host 61, harness 63) | Chưa xác minh trên thiết bị; chỉ canvas 2d, không nhận SVG path string, addPath không có tham số transform, WebView thiếu Path2D trả `CANVAS_UNSUPPORTED_METHOD` |\n| 2026-12-04 | không rõ | PHASE 5 slice: canvas animation frames - `Canvas.requestAnimationFrame` đặt callback lên timer 16 ms chung của SDK và trả id, callback nhận timestamp; `Canvas.cancelAnimationFrame` chỉ huỷ id do chính node đó đặt; callback không phải function trả `API_INVALID_ARGUMENT` | PHASE 5 | MISSING → VERIFIED 2 | `pnpm test:miniapp` (708 pass: contracts 76, compiler 152, service 168, view-runtime 117, view-web 71, device-host 61, harness 63) | Chưa xác minh trên thiết bị; không đồng bộ vsync/repaint thật, timestamp là `Date.now()` lúc timer chạy |
| 2026-12-04 | không rõ | PHASE 5 triage: `NodesRef.ref` - tài liệu WeChat nói Ref chỉ dùng trong worklet Skyline và node phải không phải virtual; WebView-first không có Skyline renderer/worklet nên chuyển MISSING → BLOCKED `PLATFORM_LIMITATION`, không thêm handler giả | PHASE 5 | MISSING → BLOCKED 1 | `pnpm check:miniapp` (inventory khớp) | Chưa xác minh trên thiết bị; mở lại chỉ khi QChat có Skyline renderer |
| 2026-12-04 | không rõ | PHASE 5 slice: NodesRef.context - query trả tag/id của node, SDK trả CanvasContext legacy cho node canvas (dựng qua `wx.createCanvasContext`) và MapContext cho node map, trả `context: null` cho video/live-player/editor/selection (QChat không có component đó) và canvas thiếu id; không bịa context thay thế | PHASE 5 | MISSING → VERIFIED 1 | `pnpm test:miniapp` (707 pass: contracts 76, compiler 152, service 167, view-runtime 117, view-web 71, device-host 61, harness 63) | Chưa xác minh trên thiết bị; chỉ canvas legacy và map có context, các loại node khác trả null thay vì context giả |
| 2026-12-04 | không rõ | PHASE 2 slice: renderer UserAgent - `wx.getRendererUserAgent` đi qua bridge async tới device host, host gửi `view.command` tag `system` command `userAgent`, WebView trả đúng `navigator.userAgent` của nó; promise resolve thành chuỗi còn invoke nhận `{ userAgent }`; reply thiếu chuỗi trả `API_FAILED`, WebView không có UserAgent trả `API_UNSUPPORTED` | PHASE 2 | MISSING → VERIFIED 1 | `pnpm test:miniapp` (706 pass: contracts 76, compiler 152, service 166, view-runtime 117, view-web 71, device-host 61, harness 63) | Chưa xác minh trên thiết bị; giá trị là nguyên văn UA của WebView, không chuẩn hoá, và QChat không đoán UA khi WebView không báo |
| 2026-12-04 | không rõ | PHASE 4 slice: batch storage - `wx.batchSetStorageSync`/`wx.batchSetStorage` ghi từng entry `{ key, value }` của `kvList`, `wx.batchGetStorageSync`/`wx.batchGetStorage` đọc từng key của `keyList` qua đúng các host call một-key đã có, theo thứ tự, một key lỗi làm hỏng cả lô, danh sách sai kiểu trả `API_INVALID_ARGUMENT`; async get trả `{ errMsg: "batchGetStorage:ok", dataList }` vì WeChat không công bố payload thành công | PHASE 4 | MISSING → VERIFIED 4 | `pnpm test:miniapp` (703 pass: contracts 76, compiler 152, service 165, view-runtime 117, view-web 70, device-host 60, harness 63) | Chưa xác minh trên thiết bị; batch chỉ atomic theo từng key (lỗi giữa lô để lại các key đã ghi trước đó), async get trả `dataList` theo đúng thứ tự `keyList` và chuỗi rỗng cho key thiếu |
| 2026-12-04 | không rõ | PHASE 5 slice: legacy canvas - `CanvasContext` có thêm `arcTo`, `transform`, `setTransform` và `createPattern`; mọi lệnh vẫn đi qua `qchat.canvas`, `createPattern` cấp handle `__qchatPattern`, `setFillStyle`/`setStrokeStyle` nhận handle thành action `setPattern`, view-runtime nạp ảnh pattern qua `window.Image` (không dùng `Image` của wx-image đang che khuất constructor DOM) rồi gọi `ctx.createPattern` và gán pattern vào thuộc tính đích; sửa luôn lỗi cũ làm `drawImage` treo vì `canvasPreload` dựng nhầm wx-image | PHASE 5 | MISSING → VERIFIED 4 | `pnpm test:miniapp` (700 pass: contracts 76, compiler 152, service 163, view-runtime 117, view-web 70, device-host 59, harness 63) | Chưa xác minh trên thiết bị; pattern chỉ nhận nguồn ảnh dạng chuỗi (không nhận canvas hay image data), WebView không có `createPattern` thì trả `CANVAS_UNSUPPORTED_METHOD` |
| 2026-12-04 | không rõ | PHASE 2 slice 4: performance buffer - `wx.getPerformance` trả singleton (`now`, `timeOrigin`, `getEntries`, `getEntriesByName`, `getEntriesByType`, `setBufferSize`, `createObserver`); entry thật chỉ gồm `appLaunch`/`route`/`firstRender` (SDK đo lúc mở trang/điều hướng) và `evaluateScript` (module loader đo thời gian chạy app/page), không bịa entry paint/package/resource, bỏ `pageId`/`referrerPageId` vì id trang QChat là chuỗi; `PerformanceObserver` giao một batch bất đồng bộ mỗi timer tick, nhận `type` hoặc `entryTypes` (không cả hai), có `supportedEntryTypes`, `disconnect`; buffer mặc định 30 entry, `setBufferSize` bỏ entry cũ nhất, size sai trả `API_INVALID_ARGUMENT`; `__qchatRecordScript` chỉ ghi khi JSON hợp lệ | PHASE 2 | MISSING → VERIFIED 11; PARTIAL → VERIFIED 1 | `pnpm test:miniapp` (697 pass: contracts 76, compiler 152, service 162, view-runtime 115, view-web 70, device-host 59, harness 63) | Chưa xác minh trên thiết bị; không có entry firstPaint/firstContentfulPaint/largestContentfulPaint/downloadPackage/resourceTiming vì WebView chưa báo; observer chạy ở timer 0 chứ không cùng lượt; `wx.reportPerformance` vẫn thiếu |
| 2026-12-04 | không rõ | PHASE 2 slice 3: realtime log - `wx.getRealtimeLogManager` trả singleton có `info`/`warn`/`error`, `setFilterMsg`/`addFilterMsg`, `in`, `getCurrentState`, `tag`; mỗi manager giữ tối đa 5 KiB và 200 dòng, dòng vượt bị bỏ; mỗi dòng thành message `realtimeLog` (level, message, tag, page, filterMsg) tới device host rồi Dart in qua `onLog` với tiền tố `[tag]`; `RealtimeTagLogManager` nối `key=value`, key không phải chuỗi trả `API_INVALID_ARGUMENT` | PHASE 2 | MISSING → VERIFIED 8; PARTIAL → VERIFIED 6 | `pnpm test:miniapp` (691 pass: contracts 76, compiler 152, service 157, view-runtime 115, view-web 70, device-host 58, harness 63) + `flutter test test/miniapp_service_host_test.dart test/miniapp_exit_state_test.dart` (24 + 5 pass) | Chưa xác minh trên thiết bị; không có backend realtime của WeChat nên log chỉ tới host/QChat, filter là metadata chứ không lọc phía server, bộ đệm cục bộ bỏ dòng vượt hạn mức |
| 2026-12-04 | không rõ | PHASE 2 slice 2: idle callback - `wx.requestIdleCallback` nhận callback + `options.timeout`, chạy trên timer 1 ms có theo dõi và trả `deadline` với ngân sách 50 ms; `timeout` đã qua thì `didTimeout = true`, `timeRemaining()` không bao giờ âm; `wx.cancelIdleCallback` chỉ huỷ callback còn chờ, id lạ thì bỏ qua; callback không phải function trả `API_INVALID_ARGUMENT` | PHASE 2 | MISSING → VERIFIED 2 | `pnpm test:miniapp` (688 pass: contracts 76, compiler 152, service 155, view-runtime 115, view-web 70, device-host 57, harness 63) | Chưa xác minh trên thiết bị; Service Runtime không phải trang nên không quan sát được nhịp rảnh thật, `deadline` chỉ là xấp xỉ 50 ms |
| 2026-12-04 | không rõ | PHASE 2 slice 1: console của Mini App - device engine tự cài `console.log`/`info`/`debug`/`warn`/`error`/`group`/`groupEnd` (QuickJS/JavaScriptCore không có console sẵn), mỗi dòng cắt 500 ký tự và tối đa 8 tham số rồi gửi thành message `console` cho host, `group` in nhãn và thụt lề hai dấu cách cho các dòng sau, `groupEnd` giảm mức, dòng rỗng không phát gì | PHASE 2 | MISSING → VERIFIED 7 | `pnpm test:miniapp` (687 pass: contracts 76, compiler 152, service 155, view-runtime 115, view-web 70, device-host 56, harness 63) | Chưa xác minh trên thiết bị; object in thành `[object Object]` thay vì inspector của WeChat; `group` chỉ thụt lề chứ không gấp/mở như devtools |
| 2026-12-04 | không rõ | PHASE 1 slice 4: trạng thái thoát trang - `onSaveExitState` chạy trên trang trên cùng ngay trước khi engine bị destroy; callback trả `{ data, expireTimeStamp }` (mặc định hết hạn sau 1 ngày), trả không có `data` thì xoá state cũ, `expireTimeStamp` không phải số trả `API_INVALID_ARGUMENT`; device host đẩy `host.exitState` với `{route, state}`; Dart lưu `exit-state.json` riêng của app (ghi atomic, quarantine file hỏng, đọc tối đa 2 MiB, không lẫn `wx.setStorage`), chỉ khôi phục khi lần mở kế tiếp vào đúng route đã lưu rồi xoá state đó, và luôn destroy dù lưu lỗi | PHASE 1 | MISSING → VERIFIED 1 | `pnpm test:miniapp` (686 pass: contracts 76, compiler 152, service 155, view-runtime 115, view-web 70, device-host 55, harness 63) + `flutter test test/miniapp_service_host_test.dart test/miniapp_exit_state_test.dart` (23 + 5 pass) | Chưa xác minh trên thiết bị; `restartStrategy` (`homePageAndLatestPage`) chưa hỗ trợ nên QChat luôn mở trang entry `app.json` và chỉ khôi phục state khi route trùng; state nằm ngoài `wx.setStorage` nên `wx.clearStorage` không xoá nó |
| 2026-12-04 | không rõ | PHASE 3 triage: phân loại 31 entry còn `MISSING` - cửa sổ/PiP PC, sự kiện capsule đổi vị trí và `wx.loadBuiltInFontFace` → `BLOCKED` `PLATFORM_LIMITATION` (11); menu share/capsule, chat WeChat, share ticket và thanh toán định kỳ → `DEFERRED` (10); chủ đề sticker, kênh hỏi đáp, thực danh, nửa màn hình, thanh ghim và menu dịch của client WeChat → `UNSUPPORTED` `EXTERNAL_SERVICE_REQUIRED` (10); `wx.restartMiniProgram` giữ `MISSING` vì cần dựng lại engine ở host | PHASE 3 | MISSING → BLOCKED 11, DEFERRED 10, UNSUPPORTED 10 | `pnpm docs:compat`; `pnpm check:miniapp` | Chỉ đổi phân loại theo MASTER-PLAN 9, không thêm handler hay fake success; entry `BLOCKED` có `blockerReason`/`unblockCondition`; PHASE 3 còn 1 `MISSING` |
| 2026-12-04 | không rõ | PHASE 3 slice 12: thoát Mini App - `wx.exitMiniProgram` chỉ nhận trong handler tap (gọi từ `onLoad`/timer trả `API_FAILED`), device host đẩy `host.request` và giữ page call chờ; `MiniAppHostBridge` có `close`/`canClose`, Dart trả success sau khi đóng màn hình Mini App rồi pop một lần dù page gọi lặp, host không có màn hình để đóng trả `API_UNSUPPORTED` | PHASE 3 | MISSING → VERIFIED 1 | `pnpm test:miniapp` (683 pass: contracts 76, compiler 152, service 155, view-runtime 115, view-web 70, device-host 52, harness 63) + `flutter test test/miniapp_service_host_test.dart` (19 pass) | Chưa xác minh trên thiết bị; chỉ đóng màn hình Mini App của QChat, không phải tiến trình WeChat |
| 2026-12-04 | không rõ | PHASE 3 slice 11: font do WebView nạp - `wx.loadFontFace` kiểm tra `family`/`source`/`desc`/`global`/`scopes` ở host rồi đẩy `view.command` tag `font` (`loadFontFace`) và giữ page call chờ; WebView nạp bằng `FontFace` + `document.fonts.add`, chỉ trả lời khi file đã nạp thật (lỗi thì `API_FAILED`), WebView không có `FontFace` trả `API_UNSUPPORTED`; chỉ nhận `scopes` chứa `webview` (`native` → `API_UNSUPPORTED`), `desc` giới hạn bảy khoá hợp lệ | PHASE 3 | MISSING → VERIFIED 1 | `pnpm test:miniapp` (682 pass: contracts 76, compiler 152, service 155, view-runtime 115, view-web 70, device-host 51, harness 63) | Chưa xác minh trên thiết bị; font chỉ sống trong WebView, `global` là toàn document, nguồn remote phụ thuộc mạng WebView |
| 2026-12-04 | không rõ | PHASE 3 slice 10: nút home trên nav bar - `view.chrome` mang `home`/`homeRoute`; WebView vẽ nút home bên trái nav bar (cạnh nút back khi có) trên mọi trang không phải trang đầu `app.json`, chạm nút gửi `__qchatNavigator` `reLaunch` tới route đó nên đi qua đúng navigation engine; `wx.hideHomeButton` tắt nút theo trang (cờ xoá khi trang đóng) và đẩy snapshot `view.chrome` mới ngay | PHASE 3 | MISSING → VERIFIED 1 | `pnpm test:miniapp` (680 pass: contracts 76, compiler 152, service 155, view-runtime 115, view-web 69, device-host 50, harness 63) | Chưa xác minh trên thiết bị; nút home nằm bên trái nav bar thay vì capsule bên phải như WeChat; chỉ hiện trên trang không phải trang đầu `app.json` |
| 2026-12-04 | không rõ | PHASE 3 slice 9: xác nhận trước khi rời trang - `wx.enableAlertBeforeUnload` lưu câu hỏi (1-128 ký tự) theo trang đang mở, `wx.disableAlertBeforeUnload` xoá; mọi lần rời trang bằng back (nút back trên nav bar, cử chỉ back, `wx.navigateBack`, `<navigator open-type="navigateBack">`) đi qua `requestBack`, đẩy `overlay` `showModal` của WebView với đúng câu hỏi và giữ page call/nav-bar ack chờ; huỷ thì fail `API_CANCELLED` và trang ở lại, xác nhận thì back thật chạy, back lần nữa khi dialog đang mở thì `API_FAILED`; điều hướng tiến không hỏi | PHASE 3 | MISSING → VERIFIED 2 | `pnpm test:miniapp` (679 pass: contracts 76, compiler 152, service 155, view-runtime 115, view-web 69, device-host 49, harness 63) | Chưa xác minh trên thiết bị; chỉ chặn back chứ không chặn điều hướng tiến; dialog là modal WebView nên nhãn nút là `OK`/`Cancel` |
| 2026-12-04 | không rõ | PHASE 3 slice 8: route event và `wx.rewriteRoute` - bảy cặp `wx.on*Route*`/`wx.off*Route*` (`onBeforeAppRoute`, `onAppRoute`, `onAppRouteDone`, `onBeforePageLoad`, `onAfterPageLoad`, `onBeforePageUnload`, `onAfterPageUnload`) là state của engine; host phát `onBeforeAppRoute` trước khi nạp module và trước khi đổi page stack nên `wx.rewriteRoute` (chỉ trong callback, mỗi event một lần, từ chối `navigateBack`/`switchTab` ngoài tab/route chưa khai báo, `preserveQuery` giữ query gốc) đổi đích thật; engine phát `onAppRoute` ngay sau, `onAppRouteDone` ở timer 0, cặp load/unload bọc `onLoad`/`onUnload`; cả bảy dùng chung `routeEventId` host sinh ra | PHASE 3 | MISSING → VERIFIED 15 | `pnpm test:miniapp` (677 pass: contracts 76, compiler 152, service 155, view-runtime 115, view-web 69, device-host 47, harness 63) | Chưa xác minh trên thiết bị; chỉ phát sự kiện route cho tuyến đã khai báo mà host thực thi, điều hướng bị host từ chối (sai URL/tab rule) không phát sự kiện nào |
| 2026-12-04 | không rõ | PHASE 3 slice 7: modal/action sheet do WebView vẽ - `wx.showModal` (title/content, `showCancel`, `confirmText`/`cancelText`) và `wx.showActionSheet` (1-6 item, `itemColor`, `alertText`, hàng huỷ) đẩy `overlay` `view.command` và giữ page call chờ; `chrome.ts` dựng dialog trên mặt theo theme sáng/tối, chạm nút/mask để đóng; `client.ts` trả lời `__qchatViewCommand`, modal trả `{confirm,cancel}`, sheet trả `tapIndex`, đóng thì `API_CANCELLED`, đổi trang thì `VIEW_COMMAND_FAILED`; device-host đăng ký `pendingCommands` và để `answerViewCommand` trả kết quả SDK | PHASE 3 | Không đổi trạng thái; bổ sung hành vi cho `wx.showModal`/`wx.showActionSheet` | `pnpm --filter @qchat/miniapp-view-web test` (69), `@qchat/miniapp-device-host` (46), `@qchat/miniapp-service-runtime` (146) | Chưa xác minh trên thiết bị; dialog dựng bằng CSS, chưa có ảnh so sánh với WeChat |
| 2026-12-04 | không rõ | PHASE 3 slice 6: toast/loading do WebView vẽ - `wx.showToast` (icon success/error/loading/none, duration, duration 0 giữ nguyên), `wx.hideToast` mới, `wx.showLoading` (mask chặn chạm) và `wx.hideLoading`; tag `view.command` mới `overlay` trong contracts, `chrome.ts` dựng DOM toast/loading trong chrome, `client.ts` áp lệnh overlay và xoá khi đổi trang, device-host trả lời SDK ngay và đẩy lệnh overlay thay vì gọi Dart host | PHASE 3 | MISSING → VERIFIED 1 (`wx.hideToast`); bổ sung hành vi cho `wx.showToast`/`wx.showLoading`/`wx.hideLoading` | `pnpm --filter @qchat/miniapp-contracts test` (76), `@qchat/miniapp-service-runtime` (146), `@qchat/miniapp-view-web` (65), `@qchat/miniapp-device-host` (45) | Chưa xác minh trên thiết bị; DOM toast/loading dựng bằng CSS, chưa có ảnh so sánh với WeChat |
| 2026-12-04 | không rõ | PHASE 3 slice 5: pull-down refresh do WebView vẽ - `ViewPullDownRefresh` trong `view.chrome` từ `enablePullDownRefresh` của page config (màu nền/text style theo nền trang), `chrome.ts` dựng indicator dưới nav bar, `client.ts` theo dõi gesture chạm và phát `onPullDownRefresh`, `wx.startPullDownRefresh`/`wx.stopPullDownRefresh` mở/đóng indicator, device-host route `qchat.page` thành `view.command` thay vì đẩy sang Dart | PHASE 3 | Không đổi trạng thái (start/stop đã VERIFIED); bổ sung hành vi | `pnpm --filter @qchat/miniapp-contracts test` (76), `@qchat/miniapp-service-runtime` (146), `@qchat/miniapp-view-web` (62), `@qchat/miniapp-device-host` (44), `@qchat/miniapp-test-harness` (63) | Chưa xác minh trên thiết bị; gesture dùng touch event của WebView, chưa có kiểm thử iOS rubber-band |
| 2026-12-04 | không rõ | PHASE 3 slice 4: nền trang do WebView vẽ — `wx.setBackgroundColor` (kèm `backgroundColorTop`/`backgroundColorBottom`) và `wx.setBackgroundTextStyle`; `ViewBackground` trong `view.chrome`, client áp `background-color`/`data-background-text-style`/biến overscroll, device-host giữ state theo trang và `<page-meta>` là writer mới hơn | PHASE 3 | MISSING → VERIFIED 2 | `pnpm --filter @qchat/miniapp-contracts test` (75), `@qchat/miniapp-service-runtime` (146), `@qchat/miniapp-view-web` (58), `@qchat/miniapp-device-host` (42) | Chưa xác minh trên thiết bị; API host chỉ phát `host.background` |
| 2026-12-04 | không rõ | PHASE 3 slice 3: hoàn thiện `wx.createAnimation` với các method 2D/3D và offset còn thiếu (`translate3d`, `rotate3d`, `scale3d`, `scaleZ`, `skew`, `matrix`, `matrix3d`, `top`, `right`, `bottom`, `left`); View Runtime dựng transform Web Animations + ghi `left/right/top/bottom` khi không có Web Animations | PHASE 3 | MISSING → VERIFIED 11 | `pnpm --filter @qchat/miniapp-service-runtime test` (145 pass), `@qchat/miniapp-view-runtime` (115 pass) | Chưa có xác minh trên thiết bị; `matrix`/`matrix3d` thay thế transform tổng hợp |
| 2026-12-04 | không rõ | PHASE 3 slice 2: tab bar cấp app do WebView tự vẽ từ `app.json` `tabBar` (text/icon/selectedIcon, màu, viền, vị trí top/bottom, badge/red dot), `onTabItemTap` khi chạm tab (kể cả tab đang mở), `wx.showTabBar`/`hideTabBar`/`setTabBarItem`/`setTabBarBadge`/`removeTabBarBadge`/`showTabBarRedDot`/`hideTabBarRedDot`; `TAB_BAR_EVENT_HANDLER`/`ViewTabBar` trong contracts, `chrome.ts` trong view-web, `TabBarState`/`readTabBarConfig`/`tabBarRequest`/`applyTabBarEvent` trong device-host, event + harness | PHASE 3 | MISSING → VERIFIED 8 | `pnpm test:miniapp` (643 pass: contracts 74, compiler 152, service 144, view-runtime 113, view-web 57, device-host 40, harness 63) | `getTabBar` (custom tab bar component) và xác minh trên thiết bị vẫn còn thiếu; `tabBar.custom` không vẽ tab bar host |
| 2026-12-04 | không rõ | PHASE 3 slice 1: navigation bar do WebView tự vẽ từ app `window` + page config, `<page-meta>` và `wx.setNavigationBarTitle`/`show\|hideNavigationBarLoading`/`setNavigationBarColor`; `view.chrome` trong contracts, `chrome.ts` trong view-web, device-host tính snapshot + `pageDepth` cho nút back, Dart forward sang WebView | PHASE 3 | MISSING → VERIFIED 4 | `pnpm test:miniapp` (628 pass: contracts 73, service 143, view-web 53, device-host 33) | Tab bar, `onTabItemTap`, `getTabBar` vẫn MISSING; chưa có xác minh trên thiết bị |
| 2026-12-04 | không rõ | PHASE 1 slice 3: page view lifecycles `onPageScroll`, `onReachBottom`, `onResize` — `PAGE_VIEW_LIFECYCLE`/`isPageViewLifecycle`, `__qchatPageLifecycle`, `sdk.pageLifecycle`, view-web scroll/resize listeners, device-host và harness routing; argument phẳng, dedupe offset, ngưỡng đáy 50 px, gỡ listener khi destroy | PHASE 1 | MISSING → VERIFIED 3 | `pnpm --filter @qchat/miniapp-service-runtime test` (143 pass), `@qchat/miniapp-view-web` (49), `@qchat/miniapp-device-host` (29) | `onTabItemTap` vẫn MISSING vì tab bar chưa được compose |
| 2026-12-04 | không rõ | PHASE 1 slice 2: `require.async`, Page/Component `groupSetData`, regression nhóm tab bar (`wx.removeTabBarBadge`), tài liệu host/conformance/PHASE 0 | PHASE 1 | MISSING → VERIFIED 2 | `pnpm test:miniapp` (616 pass) | Page event, `requirePlugin`, `moved`, `getTabBar` còn MISSING |
| 2026-12-04 | không rõ | PHASE 1 slice: requestAnimationFrame/cancelAnimationFrame, page/component getPageId, hasBehavior, selectOwnerComponent, component error lifetime, instance createMediaQueryObserver | PHASE 1 | MISSING → VERIFIED 5; MISSING → PARTIAL 1 | `pnpm --filter @qchat/miniapp-service-runtime test` (138 pass) | rAF là timer 16 ms; onReachBottom/onPageScroll/onResize/onTabItemTap, groupSetData và require.async còn MISSING |
| 2026-12-04 | không rõ | Baseline: tạo inventory 928 entry, MATRIX, PLAN-PHASE-MAP, PROGRESS | PHASE 0 | MISSING → MISSING (baseline) | chưa chạy | Baseline trung thực; phần lớn entry còn MISSING |
| 2026-12-04 | không rõ | Áp dụng mặc định mục 9 (Skyline BLOCKED, cross-mini-program/account UNSUPPORTED, share WeChat-exclusive DEFERRED) | PHASE 0 | mới phân loại | chưa chạy | Không có fake success; host trả API_UNSUPPORTED |

## C. Quyết định đang chờ chủ dự án

- Không có quyết định nào đang chờ. Các mặc định ở mục 9 của `MASTER-PLAN.md` đang được áp dụng.

## D. Blocker còn lại

<!-- GENERATED:D:START -->
| API | Trạng thái | Lý do | Điều kiện gỡ |
| --- | --- | --- | --- |
| `animate` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `clearAnimation` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `wx.getSkylineInfoSync` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `wx.getSkylineInfo` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `wx.updateWeChatApp` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần client WeChat để cập nhật phiên bản WeChat, plugin marketplace của WeChat để quản lý plugin, và một Mini Program khác mở QChat bằng wx.navigateToMiniProgram để có referrer page. |
| `wx.getPluginUpdateManager` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần client WeChat để cập nhật phiên bản WeChat, plugin marketplace của WeChat để quản lý plugin, và một Mini Program khác mở QChat bằng wx.navigateToMiniProgram để có referrer page. |
| `PluginUpdateManager.onCheckForUpdate` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần client WeChat để cập nhật phiên bản WeChat, plugin marketplace của WeChat để quản lý plugin, và một Mini Program khác mở QChat bằng wx.navigateToMiniProgram để có referrer page. |
| `PluginUpdateManager.onUpdateFailed` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần client WeChat để cập nhật phiên bản WeChat, plugin marketplace của WeChat để quản lý plugin, và một Mini Program khác mở QChat bằng wx.navigateToMiniProgram để có referrer page. |
| `PluginUpdateManager.onUpdateReady` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần client WeChat để cập nhật phiên bản WeChat, plugin marketplace của WeChat để quản lý plugin, và một Mini Program khác mở QChat bằng wx.navigateToMiniProgram để có referrer page. |
| `wx.postMessageToReferrerPage` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần client WeChat để cập nhật phiên bản WeChat, plugin marketplace của WeChat để quản lý plugin, và một Mini Program khác mở QChat bằng wx.navigateToMiniProgram để có referrer page. |
| `wx.reportPerformance` | BLOCKED | EXTERNAL_SERVICE_REQUIRED | Cần một dịch vụ giám sát hiệu năng phía QChat (endpoint nhận số liệu reportPerformance) trước khi API có thể gửi dữ liệu thật. |
| `wx.preloadSkylineView` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `UserCryptoManager.getLatestUserKey` | BLOCKED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ khóa mã hóa người dùng của WeChat (user encryptkey) cấp encryptKey, iv, version và expireTime; QChat không có dịch vụ tương đương. |
| `wx.router` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `router.addRouteBuilder` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `router.getRouteContext` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `router.removeRouteBuilder` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `wx.restartMiniProgram` | BLOCKED | PLATFORM_LIMITATION | Cần host dựng lại phiên Mini App: dispose service engine và WebView hiện tại, tạo MiniAppServiceHost mới với bundle/config/route đích rồi mở lại; cho đến khi có đường rebuild đó, không có handler thật để gọi. |
| `wx.openPhotoTopicView` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho chủ đề sticker, kênh hỏi đáp, thông tin thực danh, nửa màn hình và thanh ghim (MASTER-PLAN 9.4). |
| `wx.openInquiriesTopic` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho chủ đề sticker, kênh hỏi đáp, thông tin thực danh, nửa màn hình và thanh ghim (MASTER-PLAN 9.4). |
| `wx.openEmbeddedMiniProgram` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần catalog và session stack Mini Program do QChat host sở hữu (MASTER-PLAN 9.2). |
| `wx.onEmbeddedMiniProgramHeightChange` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho chủ đề sticker, kênh hỏi đáp, thông tin thực danh, nửa màn hình và thanh ghim (MASTER-PLAN 9.4). |
| `wx.offEmbeddedMiniProgramHeightChange` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho chủ đề sticker, kênh hỏi đáp, thông tin thực danh, nửa màn hình và thanh ghim (MASTER-PLAN 9.4). |
| `wx.navigateToMiniProgram` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần catalog và session stack Mini Program do QChat host sở hữu (MASTER-PLAN 9.2). |
| `wx.navigateBackMiniProgram` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần catalog và session stack Mini Program do QChat host sở hữu (MASTER-PLAN 9.2). |
| `wx.copyRealname` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho chủ đề sticker, kênh hỏi đáp, thông tin thực danh, nửa màn hình và thanh ghim (MASTER-PLAN 9.4). |
| `wx.loadBuiltInFontFace` | BLOCKED | PLATFORM_LIMITATION | Cần bộ font dựng sẵn do WeChat cấp (không phân phối kèm QChat) hoặc bộ font tương đương do QChat tự cấp. |
| `ScrollViewContext.closeRefresh` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `ScrollViewContext.closeTwoLevel` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `ScrollViewContext.scrollIntoView` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `ScrollViewContext.scrollTo` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `ScrollViewContext.triggerRefresh` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `ScrollViewContext.triggerTwoLevel` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `wx.setTopBarText` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho chủ đề sticker, kênh hỏi đáp, thông tin thực danh, nửa màn hình và thanh ghim (MASTER-PLAN 9.4). |
| `wx.onUserTriggerTranslation` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần menu capsule và dịch vụ dịch nội dung của client WeChat; QChat không có menu đó. |
| `wx.onUserOffTranslation` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần menu capsule và dịch vụ dịch nội dung của client WeChat; QChat không có menu đó. |
| `wx.onMenuButtonBoundingClientRectWeightChange` | BLOCKED | PLATFORM_LIMITATION | Cần capsule do client WeChat vẽ và đổi vị trí (Windows/HarmonyOS); QChat vẽ capsule trong WebView nên không có sự kiện đổi vị trí. |
| `wx.offUserTriggerTranslation` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần menu capsule và dịch vụ dịch nội dung của client WeChat; QChat không có menu đó. |
| `wx.offUserOffTranslation` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần menu capsule và dịch vụ dịch nội dung của client WeChat; QChat không có menu đó. |
| `wx.offMenuButtonBoundingClientRectWeightChange` | BLOCKED | PLATFORM_LIMITATION | Cần capsule do client WeChat vẽ và đổi vị trí (Windows/HarmonyOS); QChat vẽ capsule trong WebView nên không có sự kiện đổi vị trí. |
| `wx.setWindowSize` | BLOCKED | PLATFORM_LIMITATION | Cần nền tảng desktop có cửa sổ và PiP (Windows/macOS); WebView-first trên Android/iOS không có cửa sổ để đổi kích thước hay đo trạng thái. |
| `wx.onWindowStateChange` | BLOCKED | PLATFORM_LIMITATION | Cần nền tảng desktop có cửa sổ và PiP (Windows/macOS); WebView-first trên Android/iOS không có cửa sổ để đổi kích thước hay đo trạng thái. |
| `wx.onWindowResize` | BLOCKED | PLATFORM_LIMITATION | Cần nền tảng desktop có cửa sổ và PiP (Windows/macOS); WebView-first trên Android/iOS không có cửa sổ để đổi kích thước hay đo trạng thái. |
| `wx.onParallelStateChange` | BLOCKED | PLATFORM_LIMITATION | Cần nền tảng desktop có cửa sổ và PiP (Windows/macOS); WebView-first trên Android/iOS không có cửa sổ để đổi kích thước hay đo trạng thái. |
| `wx.offWindowStateChange` | BLOCKED | PLATFORM_LIMITATION | Cần nền tảng desktop có cửa sổ và PiP (Windows/macOS); WebView-first trên Android/iOS không có cửa sổ để đổi kích thước hay đo trạng thái. |
| `wx.offWindowResize` | BLOCKED | PLATFORM_LIMITATION | Cần nền tảng desktop có cửa sổ và PiP (Windows/macOS); WebView-first trên Android/iOS không có cửa sổ để đổi kích thước hay đo trạng thái. |
| `wx.offParallelStateChange` | BLOCKED | PLATFORM_LIMITATION | Cần nền tảng desktop có cửa sổ và PiP (Windows/macOS); WebView-first trên Android/iOS không có cửa sổ để đổi kích thước hay đo trạng thái. |
| `wx.checkIsPictureInPictureActive` | BLOCKED | PLATFORM_LIMITATION | Cần nền tảng desktop có cửa sổ và PiP (Windows/macOS); WebView-first trên Android/iOS không có cửa sổ để đổi kích thước hay đo trạng thái. |
| `wx.worklet` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.cancelAnimation` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.derived` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.getBoundingClientRect` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.scrollViewContext` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.scrollViewContext.scrollTo` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.shared` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.decay` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.Easing` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.spring` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.timing` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.delay` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.repeat` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.sequence` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.runOnJS` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `worklet.runOnUI` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `wx.setBackgroundFetchToken` | BLOCKED | EXTERNAL_SERVICE_REQUIRED | Cần một dịch vụ background fetch của QChat (nhận token, đẩy dữ liệu về thiết bị) cùng lịch chạy nền của Android/iOS; chỉ khi có cả hai mới phát onBackgroundFetchData và trả getBackgroundFetchData thật. |
| `wx.onBackgroundFetchData` | BLOCKED | EXTERNAL_SERVICE_REQUIRED | Cần một dịch vụ background fetch của QChat (nhận token, đẩy dữ liệu về thiết bị) cùng lịch chạy nền của Android/iOS; chỉ khi có cả hai mới phát onBackgroundFetchData và trả getBackgroundFetchData thật. |
| `wx.getBackgroundFetchToken` | BLOCKED | EXTERNAL_SERVICE_REQUIRED | Cần một dịch vụ background fetch của QChat (nhận token, đẩy dữ liệu về thiết bị) cùng lịch chạy nền của Android/iOS; chỉ khi có cả hai mới phát onBackgroundFetchData và trả getBackgroundFetchData thật. |
| `wx.getBackgroundFetchData` | BLOCKED | EXTERNAL_SERVICE_REQUIRED | Cần một dịch vụ background fetch của QChat (nhận token, đẩy dữ liệu về thiết bị) cùng lịch chạy nền của Android/iOS; chỉ khi có cả hai mới phát onBackgroundFetchData và trả getBackgroundFetchData thật. |
| `wx.reportMonitor` | BLOCKED | EXTERNAL_SERVICE_REQUIRED | Cần endpoint phân tích của QChat (nhận reportEvent/reportAnalytics/reportMonitor đúng schema) và dịch vụ remote config/experiment trả getExptInfoSync/getCommonConfig; chỉ khi có các dịch vụ đó mới gửi hoặc trả dữ liệu thật, không fake success. |
| `wx.reportEvent` | BLOCKED | EXTERNAL_SERVICE_REQUIRED | Cần endpoint phân tích của QChat (nhận reportEvent/reportAnalytics/reportMonitor đúng schema) và dịch vụ remote config/experiment trả getExptInfoSync/getCommonConfig; chỉ khi có các dịch vụ đó mới gửi hoặc trả dữ liệu thật, không fake success. |
| `wx.reportAnalytics` | BLOCKED | EXTERNAL_SERVICE_REQUIRED | Cần endpoint phân tích của QChat (nhận reportEvent/reportAnalytics/reportMonitor đúng schema) và dịch vụ remote config/experiment trả getExptInfoSync/getCommonConfig; chỉ khi có các dịch vụ đó mới gửi hoặc trả dữ liệu thật, không fake success. |
| `wx.getExptInfoSync` | BLOCKED | EXTERNAL_SERVICE_REQUIRED | Cần endpoint phân tích của QChat (nhận reportEvent/reportAnalytics/reportMonitor đúng schema) và dịch vụ remote config/experiment trả getExptInfoSync/getCommonConfig; chỉ khi có các dịch vụ đó mới gửi hoặc trả dữ liệu thật, không fake success. |
| `wx.getCommonConfig` | BLOCKED | EXTERNAL_SERVICE_REQUIRED | Cần endpoint phân tích của QChat (nhận reportEvent/reportAnalytics/reportMonitor đúng schema) và dịch vụ remote config/experiment trả getExptInfoSync/getCommonConfig; chỉ khi có các dịch vụ đó mới gửi hoặc trả dữ liệu thật, không fake success. |
| `wx.getUserProfile` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.getUserInfo` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.authorizeForMiniProgram` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.authorize` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.chooseAddress` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.openCard` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.addCard` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.chooseInvoiceTitle` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.chooseInvoice` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.requestSubscribeMessage` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.requestSubscribeDeviceMessage` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.checkIsAddedToMyMiniProgram` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.requirePrivacyAuthorize` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.getPrivacySetting` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.openPrivacyContract` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.onNeedPrivacyAuthorization` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.initFaceDetect` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.faceDetect` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.stopFaceDetect` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `wx.getPhoneNumber(button)` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần dịch vụ tương đương QChat cho account/privacy/subscription/card/invoice/identity/advertising (MASTER-PLAN 9.4). |
| `NodesRef.ref` | BLOCKED | PLATFORM_LIMITATION | Chỉ khi QChat bổ sung một Skyline renderer; WebView-first không có route builder Skyline hay worklet để trả Ref. |
| `wx.createRewardedVideoAd` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần provider quảng cáo thật; MASTER-PLAN 8 cấm tạo quảng cáo giả. |
| `wx.createInterstitialAd` | UNSUPPORTED | EXTERNAL_SERVICE_REQUIRED | Cần provider quảng cáo thật; MASTER-PLAN 8 cấm tạo quảng cáo giả. |
<!-- GENERATED:D:END -->
