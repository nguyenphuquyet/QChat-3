import CoreLocation
import Foundation
import MapKit
import UIKit
import WebKit

/// The locate button answers asynchronously, so its completion has to outlive
/// the call. A function type cannot carry `@escaping` on its inner parameter,
/// so the picker hands the bridge this small object instead; `send` is a method
/// parameter and can therefore be marked `@escaping`.
final class WechatLocationAnswer {
    private let handler: ([String: Any]) -> Void

    init(_ handler: @escaping ([String: Any]) -> Void) {
        self.handler = handler
    }

    func send(_ result: [String: Any]) {
        handler(result)
    }
}

/// The async half of `wx.chooseLocation`.
///
/// `chooseLocation` cannot answer inside the bridge call: the user has to pick a
/// place on a map first. The dispatcher therefore answers `nil` (the base library
/// keeps the callback pending) and this picker resolves it later through
/// `complete`.
///
/// The page is the same Tencent GL JS map the bundled `<map>` component uses, so
/// the tiles are real and no API key has to be added to the app. Reverse
/// geocoding uses `CLGeocoder` and the search list uses `MKLocalSearch`; the
/// locate button reuses the real `wx.getLocation` path, including the QChat
/// permission sheet and the iOS prompt.
///
/// `wx.choosePoi` is a different UI (a plain POI list, no map) and stays
/// unsupported, so it keeps the dispatcher's `fail not supported` answer.
final class WechatLocationPicker: NSObject {
    struct Request {
        let api: String
        let latitude: Double?
        let longitude: Double?
        /// Invoked by the page's locate button. The answer travels as a class
        /// so the bridge can hold it past this call and answer later.
        let locate: (WechatLocationAnswer) -> Void
        /// WeChat opens the map on the user's position when the caller passed
        /// no coordinates. Only set when the permission is already held, so the
        /// page does not open with a failure toast.
        let autoLocate: Bool
    }

    static let shared = WechatLocationPicker()

    private var request: Request?
    private var completion: (([String: Any]) -> Void)?
    private var controller: WechatLocationPickerController?
    private var active = false

    /// Present the map page over the top-most controller and answer once.
    func pick(
        request: Request,
        presenter: UIViewController,
        complete: @escaping ([String: Any]) -> Void
    ) {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in
                self?.pick(request: request, presenter: presenter, complete: complete)
            }
            return
        }
        guard !active else {
            complete(Self.cancel(request.api))
            return
        }
        active = true
        self.request = request
        completion = complete
        let picker = WechatLocationPickerController()
        picker.request = request
        picker.onFinish = { [weak self] result in self?.finish(result) }
        picker.modalPresentationStyle = .fullScreen
        controller = picker
        presenter.present(picker, animated: true)
    }

    private func finish(_ result: [String: Any]) {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in self?.finish(result) }
            return
        }
        guard active else { return }
        active = false
        let complete = completion
        completion = nil
        request = nil
        let picker = controller
        controller = nil
        if let picker, picker.presentingViewController != nil {
            picker.dismiss(animated: false)
        }
        complete?(result)
    }

    /// Whether the locate button may read the device. The QChat allow sheet and
    /// the iOS prompt run before the picker opens, because the sheet is a Flutter
    /// overlay in the host controller and would be hidden behind the full-screen
    /// map. A pick that is still missing the permission answers `auth deny`
    /// instead of opening an invisible dialog.
    static func canLocate() -> Bool {
        switch CLLocationManager.authorizationStatus() {
        case .authorizedWhenInUse, .authorizedAlways:
            return true
        default:
            return false
        }
    }

    /// Called when the runtime is disposed: the picker may outlive its page, so
    /// drop the callback without answering anyone.
    func cancelAll() {
        let clear = { [weak self] in
            guard let self else { return }
            self.active = false
            self.completion = nil
            self.request = nil
            let picker = self.controller
            self.controller = nil
            if let picker, picker.presentingViewController != nil {
                picker.dismiss(animated: false)
            }
        }
        if Thread.isMainThread {
            clear()
        } else {
            DispatchQueue.main.async(execute: clear)
        }
    }

    // MARK: - Arguments and answers

    /// `wx.chooseLocation({ latitude, longitude })` treats both coordinates as
    /// one optional pair; a call without them opens on the default centre and
    /// the locate button. Any finite pair, including `0, 0`, is honoured.
    static func fromArgs(
        api: String,
        args: [String: Any],
        locate: @escaping (WechatLocationAnswer) -> Void,
        autoLocate: Bool = false
    ) -> Request {
        let latitude = number(args["latitude"])
        let longitude = number(args["longitude"])
        let valid = latitude != nil && longitude != nil
        return Request(
            api: api,
            latitude: valid ? latitude : nil,
            longitude: valid ? longitude : nil,
            locate: locate,
            autoLocate: autoLocate && !valid
        )
    }

    static func success(
        latitude: Double,
        longitude: Double,
        name: String,
        address: String
    ) -> [String: Any] {
        [
            "errMsg": "chooseLocation:ok",
            "name": name,
            "address": address,
            "latitude": latitude,
            "longitude": longitude
        ]
    }

    static func failure(_ api: String, _ reason: String) -> [String: Any] {
        ["errMsg": "\(api):fail \(reason)"]
    }

    static func cancel(_ api: String) -> [String: Any] {
        ["errMsg": "\(api):fail cancel"]
    }

    static func number(_ value: Any?) -> Double? {
        let parsed: Double?
        switch value {
        case let number as NSNumber:
            parsed = number.doubleValue
        case let text as String:
            parsed = Double(text)
        default:
            parsed = nil
        }
        guard let parsed, parsed.isFinite else { return nil }
        return parsed
    }

    /// The picker labels, in the system language. The page is host-owned, so it
    /// does not go through the Mini Program's own translations.
    static func labels(language: String) -> [String: String] {
        let code = language.lowercased()
        if code.hasPrefix("vi") {
            return [
                "title": "Chọn vị trí",
                "cancel": "Hủy",
                "done": "Xong",
                "search": "Tìm địa điểm",
                "locating": "Đang lấy vị trí…",
                "mapPlace": "Vị trí trên bản đồ",
                "locateFailed": "Không lấy được vị trí",
                "mapFailed": "Không tải được bản đồ",
                "mapTimeout": "Bản đồ tải quá lâu",
                "retry": "Thử lại"
            ]
        }
        if code.hasPrefix("zh") {
            return [
                "title": "选择位置",
                "cancel": "取消",
                "done": "完成",
                "search": "搜索地点",
                "locating": "正在获取位置…",
                "mapPlace": "地图位置",
                "locateFailed": "定位失败",
                "mapFailed": "地图加载失败",
                "mapTimeout": "地图加载超时",
                "retry": "重试"
            ]
        }
        return [
            "title": "Choose location",
            "cancel": "Cancel",
            "done": "Done",
            "search": "Search places",
            "locating": "Getting location…",
            "mapPlace": "Map location",
            "locateFailed": "Could not get location",
            "mapFailed": "Map failed to load",
            "mapTimeout": "Map load timed out",
            "retry": "Retry"
        ]
    }

    /// The picker page with its labels injected before the main script runs.
    static func page(labels: [String: String]) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: labels)) ?? Data("{}".utf8)
        let json = (String(data: data, encoding: .utf8) ?? "{}")
            .replacingOccurrences(of: "<", with: "\\u003c")
        return pageSource.replacingOccurrences(of: "__QCHAT_PICKER_LABELS__", with: json)
    }

    static let pageSource = """
    <!doctype html>
    <html lang="zh-CN">
    <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
    <title>选择位置</title>
    <style>
      :root {
        --green: #07c160;
        --ink: #191919;
        --muted: #929292;
        --line: #e8e8e8;
        --surface: #ffffff;
        --background: #ededed;
      }
      * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
      html, body { margin: 0; height: 100%; overflow: hidden; background: var(--background);
        font-family: -apple-system, "SF Pro Text", "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
        color: var(--ink); }
      #map { position: absolute; inset: 0; }

      header {
        position: absolute; left: 0; right: 0; top: 0; z-index: 20;
        display: flex; align-items: center; gap: 8px;
        padding: calc(10px + env(safe-area-inset-top)) 14px 10px;
        background: rgba(255,255,255,.96); border-bottom: 1px solid var(--line);
      }
      header .title { flex: 1; text-align: center; font-size: 16px; font-weight: 600; }
      button { font: inherit; border: 0; background: none; color: var(--ink); padding: 6px 4px; }
      header button { font-size: 15px; min-width: 52px; }
      #cancel { text-align: left; color: var(--muted); }
      #done { text-align: right; color: var(--green); font-weight: 600; }
      #done[disabled] { color: var(--muted); }

      #searchWrap {
        position: absolute; left: 12px; right: 12px; top: calc(64px + env(safe-area-inset-top));
        z-index: 20;
      }
      #search {
        display: flex; align-items: center; gap: 8px;
        background: var(--surface); border: 1px solid var(--line); border-radius: 10px;
        padding: 10px 12px; box-shadow: 0 2px 10px rgba(0,0,0,.08);
      }
      #search svg { flex: none; }
      #q { flex: 1; border: 0; outline: 0; font-size: 15px; background: none; color: var(--ink); min-width: 0; }
      #q::placeholder { color: var(--muted); }
      #clear { display: none; color: var(--muted); font-size: 18px; line-height: 1; padding: 0 2px; }
      #results {
        display: none; margin-top: 6px; max-height: 46vh; overflow-y: auto;
        background: var(--surface); border: 1px solid var(--line); border-radius: 10px;
        box-shadow: 0 6px 20px rgba(0,0,0,.12);
      }
      #results.open { display: block; }
      .result { padding: 11px 12px; border-bottom: 1px solid var(--line); }
      .result:last-child { border-bottom: 0; }
      .result .name { font-size: 15px; }
      .result .addr { margin-top: 2px; font-size: 12px; color: var(--muted);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .result:active { background: var(--background); }

      #pin {
        position: absolute; left: 50%; top: 50%; z-index: 10;
        width: 28px; height: 40px; margin: -40px 0 0 -14px; pointer-events: none;
        filter: drop-shadow(0 3px 4px rgba(0,0,0,.35));
      }
      #pin::before {
        content: ""; position: absolute; left: 0; top: 0; width: 28px; height: 28px;
        border-radius: 50% 50% 50% 0; transform: rotate(-45deg);
        background: var(--green); border: 3px solid #fff;
      }
      #pin::after {
        content: ""; position: absolute; left: 9px; top: 9px; width: 10px; height: 10px;
        border-radius: 50%; background: #fff;
      }
      #pinDot {
        position: absolute; left: 50%; top: 50%; z-index: 9; width: 6px; height: 6px;
        margin: -3px 0 0 -3px; border-radius: 50%; background: rgba(0,0,0,.25); pointer-events: none;
      }

      #locate {
        position: absolute; right: 14px; z-index: 20; bottom: calc(150px + env(safe-area-inset-bottom));
        width: 44px; height: 44px; border-radius: 22px; background: var(--surface);
        border: 1px solid var(--line); box-shadow: 0 2px 10px rgba(0,0,0,.12);
        display: flex; align-items: center; justify-content: center;
      }
      #locate.busy svg { animation: spin 1s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }

      footer {
        position: absolute; left: 0; right: 0; bottom: 0; z-index: 20;
        padding: 14px 16px calc(14px + env(safe-area-inset-bottom));
        background: var(--surface); border-top: 1px solid var(--line);
        box-shadow: 0 -2px 12px rgba(0,0,0,.06);
      }
      #name { font-size: 16px; font-weight: 600; }
      #address { margin-top: 4px; font-size: 13px; color: var(--muted); min-height: 18px;
        overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2;
        -webkit-box-orient: vertical; }

      #toast {
        position: absolute; left: 50%; top: 50%; z-index: 30; transform: translate(-50%,-50%);
        max-width: 80%; padding: 10px 14px; border-radius: 8px; background: rgba(0,0,0,.75);
        color: #fff; font-size: 14px; text-align: center; display: none;
      }
      #toast.show { display: block; }
      #toast button { display: block; margin: 8px auto 0; color: #7ce0a3; font-size: 14px; }
    </style>
    </head>
    <body>
    <div id="map"></div>
    <div id="pinDot"></div>
    <div id="pin"></div>

    <header>
      <button id="cancel" type="button"></button>
      <div class="title" id="title"></div>
      <button id="done" type="button" disabled></button>
    </header>

    <div id="searchWrap">
      <div id="search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#929292" stroke-width="2"
             stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.2-3.2"></path></svg>
        <input id="q" type="search" autocomplete="off" autocorrect="off" spellcheck="false">
        <button id="clear" type="button" aria-label="clear">×</button>
      </div>
      <div id="results"></div>
    </div>

    <button id="locate" type="button" aria-label="locate">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#191919" stroke-width="2"
           stroke-linecap="round"><circle cx="12" cy="12" r="3.2"></circle>
        <path d="M12 2v3.2M12 18.8V22M2 12h3.2M18.8 12H22"></path></svg>
    </button>

    <footer>
      <div id="name"></div>
      <div id="address"></div>
    </footer>

    <div id="toast"></div>

    <script>window.__qchatPickerLabels = __QCHAT_PICKER_LABELS__;</script>
    <script>
    (function () {
      'use strict';

      var LABELS = window.__qchatPickerLabels || {};
      var SDK_KEY = '6GUBZ-WOJKX-J7H46-7WVQI-E7A66-UTB4X';
      var SDK_URL = 'https://map.qq.com/api/gljs?v=1.exp&key=' + SDK_KEY +
        '&callback=__qchatPickerMapInit';
      var DEFAULT_CENTER = { latitude: 21.0278, longitude: 105.8342 };
      var EPSILON = 1e-7;

      var map = null;
      var sdkReady = false;
      var sdkLoading = false;
      var sdkTimer = 0;
      var center = null;
      var place = null;
      var geocodeSeq = 0;
      var geocodeTimer = 0;
      var skipGeocode = null;
      var searchSeq = 0;
      var searchTimer = 0;
      var autoLocated = false;

      var el = {
        q: document.getElementById('q'),
        clear: document.getElementById('clear'),
        results: document.getElementById('results'),
        done: document.getElementById('done'),
        name: document.getElementById('name'),
        address: document.getElementById('address'),
        locate: document.getElementById('locate'),
        toast: document.getElementById('toast')
      };

      function label(key, fallback) {
        return LABELS[key] || fallback;
      }

      document.getElementById('title').textContent = label('title', 'Choose location');
      document.getElementById('cancel').textContent = label('cancel', 'Cancel');
      el.done.textContent = label('done', 'Done');
      el.q.placeholder = label('search', 'Search places');
      el.name.textContent = label('locating', 'Getting location…');

      // ---- native bridge -------------------------------------------------------

      function post(type, payload) {
        var body = Object.assign({ type: type }, payload || {});
        try {
          if (window.qchatLocationPicker && typeof window.qchatLocationPicker.post === 'function') {
            window.qchatLocationPicker.post(JSON.stringify(body));
            return;
          }
          var handlers = window.webkit && window.webkit.messageHandlers;
          if (handlers && handlers.qchatLocationPicker) {
            handlers.qchatLocationPicker.postMessage(body);
          }
        } catch (error) {
          console.error('qchat picker post', error);
        }
      }

      function toast(message, retry) {
        el.toast.textContent = message;
        if (retry) {
          var again = document.createElement('button');
          again.type = 'button';
          again.textContent = label('retry', 'Retry');
          again.addEventListener('click', function () {
            el.toast.className = '';
            loadSdk();
          });
          el.toast.appendChild(again);
        }
        el.toast.className = 'show';
      }

      // ---- map -----------------------------------------------------------------

      window.__qchatPickerMapInit = function () {
        if (sdkReady) return;
        sdkReady = true;
        sdkLoading = false;
        window.clearTimeout(sdkTimer);
        var start = center || DEFAULT_CENTER;
        try {
          map = new TMap.Map(document.getElementById('map'), {
            center: new TMap.LatLng(start.latitude, start.longitude),
            zoom: 16,
            showControl: false
          });
          map.on('idle', onIdle);
          map.on('click', function (event) {
            if (!event || !event.latLng) return;
            map.setCenter(event.latLng);
          });
          updateCenter();
          el.done.disabled = false;
          scheduleGeocode();
        } catch (error) {
          console.error('qchat picker map', error);
          toast(label('mapFailed', 'Map failed to load'), true);
        }
      };

      function loadSdk() {
        if (sdkReady || sdkLoading) return;
        sdkLoading = true;
        var previous = document.getElementById('__qchat_picker_sdk__');
        if (previous) previous.remove();
        var script = document.createElement('script');
        script.id = '__qchat_picker_sdk__';
        script.async = true;
        script.src = SDK_URL;
        script.onerror = function () {
          sdkLoading = false;
          toast(label('mapFailed', 'Map failed to load'), true);
        };
        document.body.appendChild(script);
        window.clearTimeout(sdkTimer);
        sdkTimer = window.setTimeout(function () {
          sdkLoading = false;
          if (!sdkReady) toast(label('mapTimeout', 'Map load timed out'), true);
        }, 12000);
      }

      function updateCenter() {
        if (!map) return;
        var value = map.getCenter();
        center = { latitude: Number(value.lat), longitude: Number(value.lng) };
      }

      function onIdle() {
        updateCenter();
        // A place picked from the search list keeps its name. The move that
        // follows the pick fires `idle`; do not reverse geocode the same spot
        // and replace "St Joseph Cathedral" with "Hoan Kiem, Ha Noi".
        if (skipGeocode && sameSpot(skipGeocode, center) && Date.now() < skipGeocode.until) {
          return;
        }
        skipGeocode = null;
        scheduleGeocode();
      }

      function scheduleGeocode() {
        window.clearTimeout(geocodeTimer);
        geocodeTimer = window.setTimeout(function () {
          if (!center) return;
          var id = ++geocodeSeq;
          post('geocode', { id: id, latitude: center.latitude, longitude: center.longitude });
        }, 260);
      }

      function sameSpot(a, b) {
        return !!a && !!b &&
          Math.abs(a.latitude - b.latitude) < EPSILON &&
          Math.abs(a.longitude - b.longitude) < EPSILON;
      }

      function formatCenter() {
        if (!center) return '';
        return center.latitude.toFixed(5) + ', ' + center.longitude.toFixed(5);
      }

      function showPlace(value) {
        place = value;
        el.name.textContent = value.name || label('mapPlace', 'Map location');
        el.address.textContent = value.address || formatCenter();
      }

      // ---- native -> page ------------------------------------------------------

      window.__qchatPicker = {
        init: function (data) {
          var latitude = Number(data && data.latitude);
          var longitude = Number(data && data.longitude);
          if (isFinite(latitude) && isFinite(longitude)) {
            center = { latitude: latitude, longitude: longitude };
            if (map) map.setCenter(new TMap.LatLng(latitude, longitude));
          }
          if (data && data.locate && !autoLocated) {
            autoLocated = true;
            locate();
          }
          loadSdk();
        },

        geocodeResult: function (id, data) {
          if (Number(id) !== geocodeSeq || !center) return;
          var latitude = Number(data && data.latitude);
          var longitude = Number(data && data.longitude);
          if (isFinite(latitude) && isFinite(longitude) && !sameSpot({ latitude: latitude, longitude: longitude }, center)) {
            return;
          }
          showPlace({
            latitude: center.latitude,
            longitude: center.longitude,
            name: (data && data.name) || label('mapPlace', 'Map location'),
            address: (data && data.address) || ''
          });
        },

        searchResult: function (id, list) {
          if (Number(id) !== searchSeq) return;
          renderResults(Array.isArray(list) ? list : []);
        },

        locateResult: function (data) {
          el.locate.classList.remove('busy');
          var latitude = Number(data && data.latitude);
          var longitude = Number(data && data.longitude);
          if (!isFinite(latitude) || !isFinite(longitude)) {
            toast((data && data.message) || label('locateFailed', 'Could not get location'));
            return;
          }
          geocodeSeq++;
          center = { latitude: latitude, longitude: longitude };
          place = null;
          skipGeocode = null;
          if (map) map.setCenter(new TMap.LatLng(latitude, longitude));
          scheduleGeocode();
        }
      };

      // ---- search --------------------------------------------------------------

      function renderResults(list) {
        el.results.innerHTML = '';
        if (!list.length) {
          el.results.className = '';
          return;
        }
        list.slice(0, 10).forEach(function (item) {
          var row = document.createElement('div');
          row.className = 'result';
          var name = document.createElement('div');
          name.className = 'name';
          name.textContent = item.name || label('mapPlace', 'Map location');
          var addr = document.createElement('div');
          addr.className = 'addr';
          addr.textContent = item.address || '';
          row.appendChild(name);
          row.appendChild(addr);
          row.addEventListener('click', function () {
            el.results.className = '';
            el.q.blur();
            if (item.name) el.q.value = item.name;
            var latitude = Number(item.latitude);
            var longitude = Number(item.longitude);
            if (!isFinite(latitude) || !isFinite(longitude)) return;
            // A searched POI keeps the name the user picked; the map must not
            // overwrite it with a reverse geocode of the same spot.
            geocodeSeq++;
            center = { latitude: latitude, longitude: longitude };
            skipGeocode = { latitude: latitude, longitude: longitude, until: Date.now() + 1500 };
            showPlace({
              latitude: latitude,
              longitude: longitude,
              name: item.name || label('mapPlace', 'Map location'),
              address: item.address || ''
            });
            if (map) map.setCenter(new TMap.LatLng(latitude, longitude));
          });
          el.results.appendChild(row);
        });
        el.results.className = 'open';
      }

      el.q.addEventListener('input', function () {
        var keyword = el.q.value.trim();
        el.clear.style.display = keyword ? 'block' : 'none';
        window.clearTimeout(searchTimer);
        if (keyword.length < 2) {
          searchSeq++;
          el.results.className = '';
          return;
        }
        searchTimer = window.setTimeout(function () {
          var id = ++searchSeq;
          var near = center || DEFAULT_CENTER;
          post('search', {
            id: id,
            keyword: keyword,
            latitude: near.latitude,
            longitude: near.longitude
          });
        }, 320);
      });

      el.clear.addEventListener('click', function () {
        el.q.value = '';
        el.clear.style.display = 'none';
        el.results.className = '';
        searchSeq++;
      });

      // ---- chrome --------------------------------------------------------------

      function locate() {
        el.locate.classList.add('busy');
        post('locate', {});
      }

      el.locate.addEventListener('click', locate);

      document.getElementById('cancel').addEventListener('click', function () {
        post('cancel', {});
      });

      el.done.addEventListener('click', function () {
        if (!center) return;
        var value = place && sameSpot(place, center) ? place : null;
        post('confirm', {
          latitude: center.latitude,
          longitude: center.longitude,
          name: (value && value.name) || label('mapPlace', 'Map location'),
          address: (value && value.address) || formatCenter()
        });
      });

      document.addEventListener('DOMContentLoaded', function () {
        post('ready', {});
        loadSdk();
      });
    })();
    </script>
    </body>
    </html>
    """
}

// MARK: - The page controller

private final class WechatLocationPickerController: UIViewController {
    var request: WechatLocationPicker.Request?
    var onFinish: (([String: Any]) -> Void)?

    private var webView: WKWebView?
    private var finished = false
    private let geocoder = CLGeocoder()
    private var search: MKLocalSearch?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white

        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.userContentController.add(self, name: Self.messageHandler)
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        self.webView = webView

        let html = WechatLocationPicker.page(
            labels: WechatLocationPicker.labels(
                language: Locale.current.languageCode ?? ""
            )
        )
        webView.loadHTMLString(
            html,
            baseURL: URL(string: "https://appassets.androidplatform.net/wechat-host/location-picker.html")
        )
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        webView?.configuration.userContentController
            .removeScriptMessageHandler(forName: Self.messageHandler)
    }

    // MARK: - Page messages

    private static let messageHandler = "qchatLocationPicker"

    private func sendInit() {
        var data: [String: Any] = [:]
        if let latitude = request?.latitude { data["latitude"] = latitude }
        if let longitude = request?.longitude { data["longitude"] = longitude }
        if request?.autoLocate == true { data["locate"] = true }
        send("init", [data])
    }

    private func send(_ function: String, _ arguments: [Any]) {
        let encoded = arguments.map(Self.json).joined(separator: ",")
        let script = "window.__qchatPicker && window.__qchatPicker.\(function)(\(encoded));"
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript(script, completionHandler: nil)
        }
    }

    private static func json(_ value: Any) -> String {
        guard let data = try? JSONSerialization.data(
            withJSONObject: value,
            options: [.fragmentsAllowed]
        ), let text = String(data: data, encoding: .utf8) else {
            return "null"
        }
        return text.replacingOccurrences(of: "<", with: "\\u003c")
    }

    // MARK: - Reverse geocode

    private func geocode(_ body: [String: Any]) {
        guard let latitude = WechatLocationPicker.number(body["latitude"]),
              let longitude = WechatLocationPicker.number(body["longitude"]) else {
            return
        }
        let id = (body["id"] as? NSNumber)?.intValue ?? 0
        geocoder.cancelGeocode()
        geocoder.reverseGeocodeLocation(
            CLLocation(latitude: latitude, longitude: longitude)
        ) { [weak self] placemarks, _ in
            guard let self else { return }
            let placemark = placemarks?.first
            let payload: [String: Any] = [
                "latitude": latitude,
                "longitude": longitude,
                "name": placemark.map(Self.placeName) ?? "",
                "address": placemark.map(Self.placeAddress) ?? ""
            ]
            self.send("geocodeResult", [id, payload])
        }
    }

    // MARK: - Search

    private func searchPlaces(_ body: [String: Any]) {
        let id = (body["id"] as? NSNumber)?.intValue ?? 0
        guard let keyword = (body["keyword"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines),
            !keyword.isEmpty else {
            return
        }
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = keyword
        if let latitude = WechatLocationPicker.number(body["latitude"]),
           let longitude = WechatLocationPicker.number(body["longitude"]) {
            request.region = MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: latitude, longitude: longitude),
                latitudinalMeters: 60_000,
                longitudinalMeters: 60_000
            )
        }
        let search = MKLocalSearch(request: request)
        self.search = search
        search.start { [weak self] response, _ in
            guard let self else { return }
            let list: [[String: Any]] = (response?.mapItems ?? []).prefix(10).map { item in
                let coordinate = item.placemark.coordinate
                return [
                    "name": item.name ?? "",
                    "address": Self.placeAddress(item.placemark),
                    "latitude": coordinate.latitude,
                    "longitude": coordinate.longitude
                ]
            }
            self.search = nil
            self.send("searchResult", [id, list])
        }
    }

    // MARK: - Locate and confirm

    private func locate() {
        guard let request else { return }
        let answer = WechatLocationAnswer { [weak self] result in
            guard let self else { return }
            DispatchQueue.main.async {
                if let latitude = WechatLocationPicker.number(result["latitude"]),
                   let longitude = WechatLocationPicker.number(result["longitude"]) {
                    self.send("locateResult", [["latitude": latitude, "longitude": longitude]])
                } else {
                    // A refusal, a timeout or location services being off all
                    // read as the page's own "could not get location" toast:
                    // WeChat does not put the raw `errMsg` on screen either.
                    self.send("locateResult", [[String: Any]()])
                }
            }
        }
        request.locate(answer)
    }

    private func confirm(_ body: [String: Any]) {
        guard let latitude = WechatLocationPicker.number(body["latitude"]),
              let longitude = WechatLocationPicker.number(body["longitude"]) else {
            return
        }
        let name = (body["name"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Map location"
        let address = body["address"] as? String ?? ""
        finish(WechatLocationPicker.success(
            latitude: latitude,
            longitude: longitude,
            name: name,
            address: address
        ))
    }

    private func cancelNow() {
        finish(WechatLocationPicker.cancel(request?.api ?? "chooseLocation"))
    }

    private func finish(_ result: [String: Any]) {
        guard !finished else { return }
        finished = true
        geocoder.cancelGeocode()
        search?.cancel()
        search = nil
        onFinish?(result)
    }

    // MARK: - Placemark text

    private static func placeName(_ placemark: CLPlacemark) -> String {
        for value in [
            placemark.name,
            placemark.thoroughfare,
            placemark.locality,
            placemark.subAdministrativeArea
        ] {
            if let value, !value.isEmpty { return value }
        }
        return ""
    }

    private static func placeAddress(_ placemark: CLPlacemark) -> String {
        var parts: [String] = []
        for value in [
            placemark.name,
            placemark.subThoroughfare,
            placemark.thoroughfare,
            placemark.subLocality,
            placemark.locality,
            placemark.subAdministrativeArea,
            placemark.administrativeArea,
            placemark.country
        ] {
            guard let value, !value.isEmpty, !parts.contains(value) else { continue }
            parts.append(value)
        }
        return parts.joined(separator: ", ")
    }
}

// MARK: - Delegates

extension WechatLocationPickerController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        sendInit()
    }
}

extension WechatLocationPickerController: WKScriptMessageHandler {
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == Self.messageHandler,
              let body = message.body as? [String: Any] else {
            return
        }
        switch body["type"] as? String ?? "" {
        case "ready":
            sendInit()
        case "geocode":
            geocode(body)
        case "search":
            searchPlaces(body)
        case "locate":
            locate()
        case "confirm":
            confirm(body)
        case "cancel":
            cancelNow()
        default:
            break
        }
    }
}
