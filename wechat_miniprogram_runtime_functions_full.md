# WeChat Mini Program – Runtime API Reference (đầy đủ)

Nguồn: https://developers.weixin.qq.com/miniprogram/dev/api/ (chi tiết từng hàm xem tại đó).
Ghi chú: phần đánh dấu *(bổ sung)* là các API tôi thêm từ kiến thức nền, chưa kiểm chứng trên trang.

## 0. Hàm toàn cục / framework
`App` `Page` `Component` `Behavior` `getApp` `getCurrentPages` `require` `require.async` `requirePlugin` `requirePlugin.async` `setTimeout` `clearTimeout` `setInterval` `clearInterval` `requestAnimationFrame` *(canvas)*

- `getCurrentPages()`: trả về page stack (phần tử đầu = trang chủ, cuối = trang hiện tại); không sửa stack, không gọi trong `App.onLaunch`.
- Lifecycle App: onLaunch, onShow, onHide, onError, onPageNotFound, onUnhandledRejection, onThemeChange.
- Lifecycle Page: onLoad, onShow, onReady, onHide, onUnload, onPullDownRefresh, onReachBottom, onShareAppMessage, onShareTimeline, onAddToFavorites, onPageScroll, onResize, onTabItemTap, onSaveExitState.
- Lifecycle Component: created, attached, ready, moved, detached, error.
- Page/Component instance: setData, groupSetData, selectComponent, selectAllComponents, selectOwnerComponent, getRelationNodes, triggerEvent, hasBehavior, createSelectorQuery, createIntersectionObserver, createMediaQueryObserver, animate, clearAnimation, getTabBar, getPageId, getOpenerEventChannel.

## 1. Cơ bản

### Cơ bản
- `wx.env`
- `wx.canIUse`
- `wx.base64ToArrayBuffer`
- `wx.arrayBufferToBase64`

### Hệ thống
- `wx.openSystemBluetoothSetting`
- `wx.openAppAuthorizeSetting`
- `wx.getWindowInfo`
- `wx.getSystemSetting`
- `wx.getSystemInfoSync`
- `wx.getSystemInfoAsync`
- `wx.getSystemInfo`
- `wx.getSkylineInfoSync`
- `wx.getSkylineInfo`
- `wx.getRendererUserAgent`
- `wx.getDeviceInfo`
- `wx.getDeviceBenchmarkInfo`
- `wx.getAppBaseInfo`
- `wx.getAppAuthorizeSetting`

### Cập nhật
- `wx.updateWeChatApp`
- `wx.getUpdateManager`
- `wx.getPluginUpdateManager`
- `PluginUpdateManager.onCheckForUpdate`
- `PluginUpdateManager.onUpdateFailed`
- `PluginUpdateManager.onUpdateReady`
- `UpdateManager.applyUpdate`
- `UpdateManager.onCheckForUpdate`
- `UpdateManager.onUpdateFailed`
- `UpdateManager.onUpdateReady`

### Vòng đời
- `wx.onApiCategoryChange`
- `wx.offApiCategoryChange`
- `wx.getLaunchOptionsSync`
- `wx.getEnterOptionsSync`
- `wx.getApiCategory`

### Sự kiện cấp ứng dụng
- `wx.postMessageToReferrerPage`
- `wx.postMessageToReferrerMiniProgram`
- `wx.onUnhandledRejection`
- `wx.onThemeChange`
- `wx.onPageNotFound`
- `wx.onLazyLoadError`
- `wx.onError`
- `wx.onAudioInterruptionEnd`
- `wx.onAudioInterruptionBegin`
- `wx.onAppShow`
- `wx.onAppHide`
- `wx.offUnhandledRejection`
- `wx.offThemeChange`
- `wx.offPageNotFound`
- `wx.offLazyLoadError`
- `wx.offError`
- `wx.offAudioInterruptionEnd`
- `wx.offAudioInterruptionBegin`
- `wx.offAppShow`
- `wx.offAppHide`

### Sự kiện route
- `wx.onBeforePageUnload`
- `wx.onBeforePageLoad`
- `wx.onBeforeAppRoute`
- `wx.onAppRouteDone`
- `wx.onAppRoute`
- `wx.onAfterPageUnload`
- `wx.onAfterPageLoad`
- `wx.offBeforePageUnload`
- `wx.offBeforePageLoad`
- `wx.offBeforeAppRoute`
- `wx.offAppRouteDone`
- `wx.offAppRoute`
- `wx.offAfterPageUnload`
- `wx.offAfterPageLoad`

### Debug / Log
- `wx.setEnableDebug`
- `wx.getRealtimeLogManager`
- `wx.getLogManager`
- `console.debug`
- `console.error`
- `console.group`
- `console.groupEnd`
- `console.info`
- `console.log`
- `console.warn`
- `LogManager.debug`
- `LogManager.info`
- `LogManager.log`
- `LogManager.warn`
- `RealtimeLogManager.addFilterMsg`
- `RealtimeLogManager.error`
- `RealtimeLogManager.getCurrentState`
- `RealtimeLogManager.in`
- `RealtimeLogManager.info`
- `RealtimeLogManager.setFilterMsg`
- `RealtimeLogManager.tag`
- `RealtimeLogManager.warn`
- `RealtimeTagLogManager.addFilterMsg`
- `RealtimeTagLogManager.error`
- `RealtimeTagLogManager.info`
- `RealtimeTagLogManager.setFilterMsg`
- `RealtimeTagLogManager.warn`

### Hiệu năng
- `wx.requestIdleCallback`
- `wx.reportPerformance`
- `wx.preloadWebview`
- `wx.preloadSkylineView`
- `wx.preloadAssets`
- `wx.getPerformance`
- `wx.cancelIdleCallback`
- `PerformanceEntry`
- `EntryList.getEntries`
- `EntryList.getEntriesByName`
- `EntryList.getEntriesByType`
- `Performance.createObserver`
- `Performance.getEntries`
- `Performance.getEntriesByName`
- `Performance.getEntriesByType`
- `Performance.setBufferSize`
- `PerformanceObserver.disconnect`
- `PerformanceObserver.observe`

### Subpackage / Mã hóa
- `wx.preDownloadSubpackage`
- `PreDownloadSubpackageTask.onProgressUpdate`
- `wx.getUserCryptoManager`
- `UserCryptoManager.getLatestUserKey`
- `UserCryptoManager.getRandomValues`

## 2. Route

### Route
- `wx.switchTab`
- `wx.rewriteRoute`
- `wx.reLaunch`
- `wx.redirectTo`
- `wx.navigateTo`
- `wx.navigateBack`
- `EventChannel.emit`
- `EventChannel.off`
- `EventChannel.on`
- `EventChannel.once`

### Custom route
- `wx.router`
- `router.addRouteBuilder`
- `router.getRouteContext`
- `router.removeRouteBuilder`

### Nhảy sang ứng dụng khác
- `wx.restartMiniProgram`
- `wx.requestAutomaticRepayment`
- `wx.openPhotoTopicView`
- `wx.openOfficialAccountProfile`
- `wx.openOfficialAccountChat`
- `wx.openOfficialAccountArticle`
- `wx.openInquiriesTopic`
- `wx.openEmbeddedMiniProgram`
- `wx.onEmbeddedMiniProgramHeightChange`
- `wx.offEmbeddedMiniProgramHeightChange`
- `wx.navigateToMiniProgram`
- `wx.navigateBackMiniProgram`
- `wx.exitMiniProgram`
- `wx.copyRealname`

### Chat tool
- `wx.shareVideoToGroup`
- `wx.shareImageToGroup`
- `wx.shareFileToGroup`
- `wx.shareEmojiToGroup`
- `wx.shareAppMessageToGroup`
- `wx.selectGroupMembers`
- `wx.openChatTool`
- `wx.notifyGroupMembers`
- `wx.getChatToolInfo`
- `wx.enterChatToolMode`

### Chia sẻ
- `wx.updateShareMenu`
- `wx.showShareMenu`
- `wx.showShareImageMenu`
- `wx.shareVideoMessage`
- `wx.shareToOfficialAccount`
- `wx.shareFileMessage`
- `wx.onCopyUrl`
- `wx.offCopyUrl`
- `wx.hideShareMenu`
- `wx.getShareInfo`
- `wx.authPrivateMessage`

## 3. Giao diện

### Tương tác
- `wx.showToast`
- `wx.showModal`
- `wx.showLoading`
- `wx.showActionSheet`
- `wx.hideToast`
- `wx.hideLoading`
- `wx.enableAlertBeforeUnload`
- `wx.disableAlertBeforeUnload`

### Navigation bar
- `wx.showNavigationBarLoading`
- `wx.setNavigationBarTitle`
- `wx.setNavigationBarColor`
- `wx.hideNavigationBarLoading`
- `wx.hideHomeButton`

### Nền
- `wx.setBackgroundTextStyle`
- `wx.setBackgroundColor`

### TabBar
- `wx.showTabBarRedDot`
- `wx.showTabBar`
- `wx.setTabBarStyle`
- `wx.setTabBarItem`
- `wx.setTabBarBadge`
- `wx.removeTabBarBadge`
- `wx.hideTabBarRedDot`
- `wx.hideTabBar`

### Font / Refresh / Scroll
- `wx.loadFontFace`
- `wx.loadBuiltInFontFace`
- `wx.stopPullDownRefresh`
- `wx.startPullDownRefresh`
- `wx.pageScrollTo`
- `ScrollViewContext.closeRefresh`
- `ScrollViewContext.closeTwoLevel`
- `ScrollViewContext.scrollIntoView`
- `ScrollViewContext.scrollTo`
- `ScrollViewContext.triggerRefresh`
- `ScrollViewContext.triggerTwoLevel`

### Animation
- `wx.createAnimation`
- `Animation.backgroundColor`
- `Animation.bottom`
- `Animation.export`
- `Animation.height`
- `Animation.left`
- `Animation.matrix`
- `Animation.matrix3d`
- `Animation.opacity`
- `Animation.right`
- `Animation.rotate`
- `Animation.rotate3d`
- `Animation.rotateX`
- `Animation.rotateY`
- `Animation.rotateZ`
- `Animation.scale`
- `Animation.scale3d`
- `Animation.scaleX`
- `Animation.scaleY`
- `Animation.scaleZ`
- `Animation.skew`
- `Animation.skewX`
- `Animation.skewY`
- `Animation.step`
- `Animation.top`
- `Animation.translate`
- `Animation.translate3d`
- `Animation.translateX`
- `Animation.translateY`
- `Animation.translateZ`
- `Animation.width`

### Khác
- `wx.setTopBarText`
- `wx.nextTick`
- `wx.onUserTriggerTranslation`
- `wx.onUserOffTranslation`
- `wx.onMenuButtonBoundingClientRectWeightChange`
- `wx.offUserTriggerTranslation`
- `wx.offUserOffTranslation`
- `wx.offMenuButtonBoundingClientRectWeightChange`
- `wx.getMenuButtonBoundingClientRect`

### Cửa sổ
- `wx.setWindowSize`
- `wx.onWindowStateChange`
- `wx.onWindowResize`
- `wx.onParallelStateChange`
- `wx.offWindowStateChange`
- `wx.offWindowResize`
- `wx.offParallelStateChange`
- `wx.checkIsPictureInPictureActive`

### Worklet
- `wx.worklet`
- `worklet.cancelAnimation`
- `worklet.derived`
- `worklet.getBoundingClientRect`
- `worklet.scrollViewContext`
- `worklet.scrollViewContext.scrollTo`
- `worklet.shared`
- `worklet.decay`
- `worklet.Easing`
- `worklet.spring`
- `worklet.timing`
- `worklet.delay`
- `worklet.repeat`
- `worklet.sequence`
- `worklet.runOnJS`
- `worklet.runOnUI`

## 4. Mạng

### Request
- `wx.request`
- `RequestTask.abort`
- `RequestTask.offChunkReceived`
- `RequestTask.offHeadersReceived`
- `RequestTask.onChunkReceived`
- `RequestTask.onHeadersReceived`

### Download/Upload
- `wx.downloadFile`
- `DownloadTask.abort`
- `DownloadTask.offHeadersReceived`
- `DownloadTask.offProgressUpdate`
- `DownloadTask.onHeadersReceived`
- `DownloadTask.onProgressUpdate`
- `wx.uploadFile`
- `UploadTask.abort`
- `UploadTask.offHeadersReceived`
- `UploadTask.offProgressUpdate`
- `UploadTask.onHeadersReceived`
- `UploadTask.onProgressUpdate`

### WebSocket
- `wx.sendSocketMessage`
- `wx.onSocketOpen`
- `wx.onSocketMessage`
- `wx.onSocketError`
- `wx.onSocketClose`
- `wx.connectSocket`
- `wx.closeSocket`
- `SocketTask.close`
- `SocketTask.onClose`
- `SocketTask.onError`
- `SocketTask.onMessage`
- `SocketTask.onOpen`
- `SocketTask.send`

### mDNS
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

### TCP
- `wx.createTCPSocket`
- `TCPSocket.bindWifi`
- `TCPSocket.close`
- `TCPSocket.connect`
- `TCPSocket.offBindWifi`
- `TCPSocket.offClose`
- `TCPSocket.offConnect`
- `TCPSocket.offError`
- `TCPSocket.offMessage`
- `TCPSocket.onBindWifi`
- `TCPSocket.onClose`
- `TCPSocket.onConnect`
- `TCPSocket.onError`
- `TCPSocket.onMessage`
- `TCPSocket.write`

### UDP
- `wx.createUDPSocket`
- `UDPSocket.bind`
- `UDPSocket.close`
- `UDPSocket.connect`
- `UDPSocket.offClose`
- `UDPSocket.offError`
- `UDPSocket.offListening`
- `UDPSocket.offMessage`
- `UDPSocket.onClose`
- `UDPSocket.onError`
- `UDPSocket.onListening`
- `UDPSocket.onMessage`
- `UDPSocket.send`
- `UDPSocket.setTTL`
- `UDPSocket.write`

## 5. Thanh toán

### Thanh toán (Bỏ qua)
- `wx.verifyHKPaymentPassword`
- `wx.requestVirtualPayment`
- `wx.requestPluginPayment`
- `wx.requestPayment`
- `wx.requestOrderPayment`
- `wx.requestMerchantTransfer`
- `wx.requestCommonPayment`
- `wx.requestAppleSubscribeSign`
- `wx.openHKOfflinePayView`
- `wx.jumpToOfflinePay`
- `wx.createGlobalPayment`
- `GlobalPayment.abort`
- `GlobalPayment.openMethodPicker`
- `GlobalPayment.requestGlobalPayment`

## 6. Storage & Analytics

### Storage
- `wx.setStorageSync`
- `wx.setStorage`
- `wx.revokeBufferURL`
- `wx.removeStorageSync`
- `wx.removeStorage`
- `wx.getStorageSync`
- `wx.getStorageInfoSync`
- `wx.getStorageInfo`
- `wx.getStorage`
- `wx.createBufferURL`
- `wx.clearStorageSync`
- `wx.clearStorage`
- `wx.batchSetStorageSync`
- `wx.batchSetStorage`
- `wx.batchGetStorageSync`
- `wx.batchGetStorage`

### Background fetch
- `wx.setBackgroundFetchToken`
- `wx.onBackgroundFetchData`
- `wx.getBackgroundFetchToken`
- `wx.getBackgroundFetchData`

### CacheManager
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

### Analytics
- `wx.reportMonitor`
- `wx.reportEvent`
- `wx.reportAnalytics`
- `wx.getExptInfoSync`
- `wx.getCommonConfig`

## 7. Canvas

### Canvas
- `wx.createOffscreenCanvas`
- `wx.createCanvasContext`
- `wx.canvasToTempFilePath`
- `wx.canvasPutImageData`
- `wx.canvasGetImageData`
- `Canvas.cancelAnimationFrame`
- `Canvas.createImage`
- `Canvas.createImageData`
- `Canvas.createPath2D`
- `Canvas.getContext`
- `Canvas.requestAnimationFrame`
- `Canvas.toDataURL`
- `OffscreenCanvas.createImage`
- `OffscreenCanvas.getContext`
- `CanvasGradient.addColorStop`

### CanvasContext (legacy)
- `CanvasContext.arc`
- `CanvasContext.arcTo`
- `CanvasContext.beginPath`
- `CanvasContext.bezierCurveTo`
- `CanvasContext.clearRect`
- `CanvasContext.clip`
- `CanvasContext.closePath`
- `CanvasContext.createCircularGradient`
- `CanvasContext.createLinearGradient`
- `CanvasContext.createPattern`
- `CanvasContext.draw`
- `CanvasContext.drawImage`
- `CanvasContext.fill`
- `CanvasContext.fillRect`
- `CanvasContext.fillText`
- `CanvasContext.lineTo`
- `CanvasContext.measureText`
- `CanvasContext.moveTo`
- `CanvasContext.quadraticCurveTo`
- `CanvasContext.rect`
- `CanvasContext.restore`
- `CanvasContext.rotate`
- `CanvasContext.save`
- `CanvasContext.scale`
- `CanvasContext.setFillStyle`
- `CanvasContext.setFontSize`
- `CanvasContext.setGlobalAlpha`
- `CanvasContext.setLineCap`
- `CanvasContext.setLineDash`
- `CanvasContext.setLineJoin`
- `CanvasContext.setLineWidth`
- `CanvasContext.setMiterLimit`
- `CanvasContext.setShadow`
- `CanvasContext.setStrokeStyle`
- `CanvasContext.setTextAlign`
- `CanvasContext.setTextBaseline`
- `CanvasContext.setTransform`
- `CanvasContext.stroke`
- `CanvasContext.strokeRect`
- `CanvasContext.strokeText`
- `CanvasContext.transform`
- `CanvasContext.translate`

### Path2D
- `Path2D.addPath`
- `Path2D.arc`
- `Path2D.arcTo`
- `Path2D.bezierCurveTo`
- `Path2D.closePath`
- `Path2D.ellipse`
- `Path2D.lineTo`
- `Path2D.moveTo`
- `Path2D.quadraticCurveTo`
- `Path2D.rect`

## 8. Media

### Map
- `wx.createMapContext`
- `MapContext.addArc`
- `MapContext.addCustomLayer`
- `MapContext.addGroundOverlay`
- `MapContext.addMarkers`
- `MapContext.addVisualLayer`
- `MapContext.eraseLines`
- `MapContext.executeVisualLayerCommand`
- `MapContext.fromScreenLocation`
- `MapContext.getCenterLocation`
- `MapContext.getRegion`
- `MapContext.getRotate`
- `MapContext.getScale`
- `MapContext.getSkew`
- `MapContext.includePoints`
- `MapContext.initMarkerCluster`
- `MapContext.moveAlong`
- `MapContext.moveToLocation`
- `MapContext.on`
- `MapContext.openMapApp`
- `MapContext.removeArc`
- `MapContext.removeCustomLayer`
- `MapContext.removeGroundOverlay`
- `MapContext.removeMarkers`
- `MapContext.removeVisualLayer`
- `MapContext.setBoundary`
- `MapContext.setCenterOffset`
- `MapContext.setLocMarkerIcon`
- `MapContext.toScreenLocation`
- `MapContext.translateMarker`
- `MapContext.updateGroundOverlay`

### Ảnh
- `wx.saveImageToPhotosAlbum`
- `wx.previewMedia`
- `wx.previewImage`
- `wx.getImageInfo`
- `wx.editImage`
- `wx.cropImage`
- `wx.compressImage`
- `wx.chooseMessageFile`
- `wx.chooseImage`

### Video
- `wx.saveVideoToPhotosAlbum`
- `wx.saveMediaToPhotosAlbum`
- `wx.openVideoEditor`
- `wx.getVideoInfo`
- `wx.createVideoContext`
- `wx.compressVideo`
- `wx.chooseVideo`
- `wx.chooseMedia`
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

### Audio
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

### Chưa lấy chi tiết (bổ sung)
- `wx.getBackgroundAudioManager`
- `wx.getRecorderManager`
- `wx.createCameraContext`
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
- `CameraContext.takePhoto`
- `CameraContext.startRecord`
- `CameraContext.stopRecord`
- `CameraContext.onCameraFrame`

## 9. Vị trí & File

### Vị trí
- `wx.stopLocationUpdate`
- `wx.startLocationUpdateBackground`
- `wx.startLocationUpdate`
- `wx.openLocation`
- `wx.onLocationChangeError`
- `wx.onLocationChange`
- `wx.offLocationChangeError`
- `wx.offLocationChange`
- `wx.getLocation`
- `wx.getFuzzyLocation`
- `wx.choosePoi`
- `wx.chooseLocation`

### File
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

## 10. Open API

### Open API
- `wx.pluginLogin`
- `wx.login`
- `wx.checkSession`
- `wx.getAccountInfoSync`
- `wx.getUserProfile`
- `wx.getUserInfo`
- `wx.authorizeForMiniProgram`
- `wx.authorize`
- `wx.openSetting`
- `wx.getSetting`
- `wx.chooseAddress`
- `wx.openCard`
- `wx.addCard`
- `wx.chooseInvoiceTitle`
- `wx.chooseInvoice`
- `wx.startSoterAuthentication`
- `wx.checkIsSupportSoterAuthentication`
- `wx.checkIsSoterEnrolledInDevice`
- `wx.shareToWeRun`
- `wx.getWeRunData`
- `wx.requestSubscribeMessage`
- `wx.requestSubscribeDeviceMessage`
- `wx.checkIsAddedToMyMiniProgram`
- `wx.requirePrivacyAuthorize`
- `wx.getPrivacySetting`
- `wx.openPrivacyContract`
- `wx.onNeedPrivacyAuthorization`
- `wx.initFaceDetect`
- `wx.faceDetect`
- `wx.stopFaceDetect`
- `wx.getUserInfo`
- `wx.getPhoneNumber(button)`
- `wx.openCustomerServiceChat`
- `wx.openChannelsUserProfile`
- `wx.openChannelsActivity`
- `wx.openChannelsLive`
- `wx.openChannelsEvent`
- `wx.getChannelsLiveInfo`
- `wx.getChannelsLiveNoticeInfo`
- `wx.reserveChannelsLive`
- `wx.openStoreCouponDetail`
- `wx.openStoreOrderDetail`
- `wx.openBusinessView`
- `wx.openSingleStickerView`
- `wx.openStickerIPView`
- `wx.openStickerSetView`
- `wx.openEmoticon`

## 11. Thiết bị

### Bluetooth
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

### Beacon
- `wx.stopBeaconDiscovery`
- `wx.startBeaconDiscovery`
- `wx.onBeaconUpdate`
- `wx.onBeaconServiceChange`
- `wx.offBeaconUpdate`
- `wx.offBeaconServiceChange`
- `wx.getBeacons`

### NFC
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

### Wi-Fi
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

### Lịch / Danh bạ
- `wx.addPhoneRepeatCalendar`
- `wx.addPhoneCalendar`
- `wx.chooseContact`
- `wx.addPhoneContact`
- `wx.checkIsOpenAccessibility`

### Pin / Clipboard
- `wx.onBatteryInfoChange`
- `wx.offBatteryInfoChange`
- `wx.getBatteryInfoSync`
- `wx.getBatteryInfo`
- `wx.setClipboardData`
- `wx.getClipboardData`

### HCE
- `wx.stopHCE`
- `wx.startHCE`
- `wx.sendHCEMessage`
- `wx.onHCEMessage`
- `wx.offHCEMessage`
- `wx.getHCEState`

### Mạng
- `wx.onNetworkWeakChange`
- `wx.onNetworkStatusChange`
- `wx.offNetworkWeakChange`
- `wx.offNetworkStatusChange`
- `wx.getNetworkType`
- `wx.getLocalIPAddress`
- `wx.getRandomValues`

### Màn hình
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

### Bàn phím
- `wx.onKeyUp`
- `wx.onKeyDown`
- `wx.onKeyboardHeightChange`
- `wx.offKeyUp`
- `wx.offKeyDown`
- `wx.offKeyboardHeightChange`
- `wx.hideKeyboard`
- `wx.getSelectedTextRange`

### Cảm biến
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

### Khác
- `wx.scanCode`
- `wx.sendSms`
- `wx.vibrateShort`
- `wx.vibrateLong`
- `wx.onMemoryWarning`
- `wx.offMemoryWarning`

## 12. WXML & Third-party

### WXML
- `wx.createSelectorQuery`
- `wx.createIntersectionObserver`
- `wx.createMediaQueryObserver`
- `NodesRef.boundingClientRect`
- `NodesRef.context`
- `NodesRef.fields`
- `NodesRef.node`
- `NodesRef.ref`
- `NodesRef.scrollOffset`
- `SelectorQuery.exec`
- `SelectorQuery.in`
- `SelectorQuery.select`
- `SelectorQuery.selectAll`
- `SelectorQuery.selectViewport`
- `SelectorQuery.selectNode`
- `IntersectionObserver.disconnect`
- `IntersectionObserver.observe`
- `IntersectionObserver.relativeTo`
- `IntersectionObserver.relativeToViewport`
- `TextNode.getBoxesForRange`

### Third-party
- `wx.getExtConfigSync`
- `wx.getExtConfig`

### Worker / Ads / Khác (bổ sung)
- `wx.createWorker`
- `Worker.postMessage`
- `Worker.onMessage`
- `Worker.terminate`
- `wx.createRewardedVideoAd`
- `wx.createInterstitialAd`
- `wx.createVKSession`
- `wx.createInferenceSession`
- `wx.createVideoDecoder`
- `wx.getGroupEnterInfo`
- `wx.getGameClubData`

## Ghi chú
- Hầu hết `wx.*` có biến thể `Sync`, hỗ trợ `success/fail/complete` hoặc Promise.
- Một số API chỉ tồn tại khi đủ phiên bản thư viện cơ sở: dùng `wx.canIUse()` để kiểm tra.
- Không có `window`/`document`.
