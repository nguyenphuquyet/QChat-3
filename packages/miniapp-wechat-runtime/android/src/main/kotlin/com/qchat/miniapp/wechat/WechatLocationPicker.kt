package com.qchat.miniapp.wechat

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * The async half of `wx.chooseLocation`.
 *
 * `chooseLocation` cannot answer inside the bridge call: the user has to pick a
 * place on a map first. The dispatcher therefore returns `null` (the base library
 * keeps the callback pending) and [WechatLocationPickerActivity] answers through
 * [take] -> the callback the bridge installed, which resolves the pending call
 * with `invokeCallback`.
 *
 * The page is the same Tencent GL JS map the bundled `<map>` component uses, so
 * the tiles are real and no API key has to be added to the app. The reverse
 * geocode and the search list come from the platform `Geocoder`; the locate
 * button reuses the real `wx.getLocation` path, including the QChat permission
 * sheet and the Android runtime prompt.
 *
 * `wx.choosePoi` is a different UI (a plain POI list, no map) and stays
 * unsupported, so it keeps the dispatcher's `fail not supported` answer.
 */
internal object WechatLocationPicker {
    /** One pending pick. [locate] is the bridge's real `getLocation` call. */
    data class Request(
        val api: String,
        val latitude: Double?,
        val longitude: Double?,
        val locate: ((JSONObject) -> Unit) -> Unit,
        /**
         * WeChat opens the map on the user's position when the caller passed no
         * coordinates. Only set when the permission is already held, so the
         * page does not open with a failure toast.
         */
        val autoLocate: Boolean,
    )

    private class Pending(
        val request: Request,
        val onResult: (JSONObject) -> Unit,
    )

    private val pending = ConcurrentHashMap<String, Pending>()

    /**
     * One pick at a time. A second `chooseLocation` while the map is open (a
     * double tap, or two buttons) is answered with `cancel` instead of stacking
     * a second activity over the first.
     */
    private val active = AtomicReference<String?>(null)

    /** Launch the picker activity and deliver the answer on the main thread. */
    fun request(context: Context, request: Request, onResult: (JSONObject) -> Unit) {
        val id = UUID.randomUUID().toString()
        if (!active.compareAndSet(null, id)) {
            onResult(cancel(request.api))
            return
        }
        val answered = AtomicBoolean(false)
        val deliver: (JSONObject) -> Unit = { result ->
            if (answered.compareAndSet(false, true)) {
                // Only the request that still owns the slot releases it; a
                // late answer from a picker that outlived its runtime must not
                // free a newer one.
                active.compareAndSet(id, null)
                onResult(result)
            }
        }
        pending[id] = Pending(request, deliver)
        val intent = Intent(context, WechatLocationPickerActivity::class.java)
            .putExtra(WechatLocationPickerActivity.EXTRA_REQUEST_ID, id)
        if (context !is Activity) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
        } catch (_: Exception) {
            pending.remove(id)
            deliver(failure(request.api, "start activity failed"))
        }
    }

    /** Claim a request for the picker activity. Returns null after a dispose. */
    internal fun take(id: String): Pair<Request, (JSONObject) -> Unit>? {
        val item = pending.remove(id) ?: return null
        return item.request to item.onResult
    }

    fun cancelAll() {
        pending.clear()
        active.set(null)
    }

    /**
     * Whether the locate button may read the device. The QChat allow sheet and
     * the Android prompt run before the picker opens, because the sheet is a
     * Flutter overlay in the host activity and would be hidden behind the
     * full-screen map. A pick that is still missing the permission answers
     * `auth deny` instead of opening an invisible dialog.
     */
    fun canLocate(context: Context): Boolean = try {
        ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION,
        ) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_COARSE_LOCATION,
            ) == PackageManager.PERMISSION_GRANTED
    } catch (_: Exception) {
        false
    }

    /**
     * `wx.chooseLocation({ latitude, longitude })` treats both coordinates as
     * one optional pair; a call without them opens on the default centre and
     * the locate button. Any finite pair, including `0, 0`, is honoured.
     */
    fun fromArgs(
        api: String,
        args: JSONObject,
        autoLocate: Boolean = false,
        locate: ((JSONObject) -> Unit) -> Unit,
    ): Request {
        val latitude = number(args.opt("latitude"))
        val longitude = number(args.opt("longitude"))
        val valid = latitude != null && longitude != null
        return Request(
            api = api,
            latitude = if (valid) latitude else null,
            longitude = if (valid) longitude else null,
            locate = locate,
            autoLocate = autoLocate && !valid,
        )
    }

    fun success(
        latitude: Double,
        longitude: Double,
        name: String,
        address: String,
    ): JSONObject = JSONObject()
        .put("errMsg", "chooseLocation:ok")
        .put("name", name)
        .put("address", address)
        .put("latitude", latitude)
        .put("longitude", longitude)

    fun failure(api: String, reason: String): JSONObject =
        JSONObject().put("errMsg", "$api:fail $reason")

    fun cancel(api: String): JSONObject =
        JSONObject().put("errMsg", "$api:fail cancel")

    /**
     * The picker labels, in the system language. The page is host-owned, so it
     * does not go through the Mini Program's own translations.
     */
    fun labels(locale: Locale): JSONObject {
        val language = locale.language.lowercase(Locale.ROOT)
        return when {
            language == "vi" -> JSONObject()
                .put("title", "Chọn vị trí")
                .put("cancel", "Hủy")
                .put("done", "Xong")
                .put("search", "Tìm địa điểm")
                .put("locating", "Đang lấy vị trí…")
                .put("mapPlace", "Vị trí trên bản đồ")
                .put("locateFailed", "Không lấy được vị trí")
                .put("mapFailed", "Không tải được bản đồ")
                .put("mapTimeout", "Bản đồ tải quá lâu")
                .put("retry", "Thử lại")

            language == "zh" -> JSONObject()
                .put("title", "选择位置")
                .put("cancel", "取消")
                .put("done", "完成")
                .put("search", "搜索地点")
                .put("locating", "正在获取位置…")
                .put("mapPlace", "地图位置")
                .put("locateFailed", "定位失败")
                .put("mapFailed", "地图加载失败")
                .put("mapTimeout", "地图加载超时")
                .put("retry", "重试")

            else -> JSONObject()
                .put("title", "Choose location")
                .put("cancel", "Cancel")
                .put("done", "Done")
                .put("search", "Search places")
                .put("locating", "Getting location…")
                .put("mapPlace", "Map location")
                .put("locateFailed", "Could not get location")
                .put("mapFailed", "Map failed to load")
                .put("mapTimeout", "Map load timed out")
                .put("retry", "Retry")
        }
    }

    /** The picker page with its labels injected before the main script runs. */
    fun html(labels: JSONObject): String =
        PAGE.replace("__QCHAT_PICKER_LABELS__", WechatJson.scriptJson(labels))

    private fun number(value: Any?): Double? {
        val parsed = when (value) {
            is Number -> value.toDouble()
            is String -> value.toDoubleOrNull()
            else -> null
        }
        return parsed?.takeIf { it.isFinite() }
    }

    private val PAGE = """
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
    """.trimIndent()
}
