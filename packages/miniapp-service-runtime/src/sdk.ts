/**
 * The JavaScript SDK bootstrap that runs inside the Service Runtime engine.
 *
 * It is the only code that defines `App`, `Page`, `Component`, `getApp`,
 * `getCurrentPages`, `setData`, `wx.*` and the tracked timers. The host installs
 * one object, `__qchatHost`, with `emit(json)`, `sync(method, json)` and
 * `currentRoute`; nothing else is exposed. The same source runs on Node, QuickJS
 * and JavaScriptCore.
 *
 * `wx.*` calls leave the engine as one of two message shapes:
 * - `bridge.request` for asynchronous APIs; the host answers by id.
 * - `host.sync` for the APIs that must return a value immediately (storage and
 *   system information). The adapter installs `sync` as a synchronous native
 *   function, so no Promise or timer is involved.
 */

import { COMPONENT_REGISTRY } from "@qchat/miniapp-contracts";

/**
 * The component capabilities `wx.canIUse` answers from. A component is claimed
 * only when it is not `Unsupported`, and a property is claimed only when the
 * registry declares it. Value-level claims are limited to the values the View
 * Runtime actually implements; everything else is false rather than optimistic.
 */
const CAN_I_USE_COMPONENTS = COMPONENT_REGISTRY
  .filter((component) => component.status !== "Unsupported")
  .map((component) => ({ name: component.name, properties: component.properties }));

const CAN_I_USE_PROPERTY_VALUES: Readonly<Record<string, readonly string[]>> = {
  "button.size": ["default", "mini"],
  "input.type": ["text", "number", "digit", "idcard"],
  "picker.mode": ["selector", "multiSelector", "date", "time", "datetime"],
};

export const SDK_SOURCE = String.raw`
(function () {
  "use strict";
  var host = globalThis.__qchatHost;
  if (!host || typeof host.emit !== "function") throw new Error("__qchatHost is missing");
  var app = null;
  var pageDefs = Object.create(null);
  var componentDefs = Object.create(null);
  var componentInstances = Object.create(null);
  var stack = [];
  var opened = new Set();
  var launchOptions = { path: "", query: {}, scene: 1001 };
  // The last onSaveExitState value, waiting for the first page of the next
  // launch. It is not part of wx.getLaunchOptionsSync, which never carries it.
  var launchExitState = null;
  var appListeners = {
    error: [], unhandled: [], notFound: [], show: [], hide: [],
    lazyLoadError: [], audioInterruptionBegin: [], audioInterruptionEnd: [],
    localServiceFound: [], localServiceLost: [], localServiceResolveFail: [],
    localServiceDiscoveryStop: []
  };
  var timers = new Set();
  var calls = Object.create(null);
  var callSeq = 0;
  // Task objects (upload/download/socket) live here; the host addresses them by
  // the id the SDK generated, never by a host handle (ADR 015).
  var tasks = Object.create(null);
  var taskSeq = { u: 0, d: 0, w: 0, r: 0, t: 0, p: 0, a: 0, b: 0 };
  var nativeSetTimeout = globalThis.setTimeout;
  var nativeClearTimeout = globalThis.clearTimeout;
  var nativeSetInterval = globalThis.setInterval;
  var nativeClearInterval = globalThis.clearInterval;
  var MAX_STACK = Number(host.maxPageStack) || 10;
  var TAB_PAGES = Array.isArray(host.tabPages) ? host.tabPages.slice() : [];
  var ROUTE_PAGES = Array.isArray(host.routes) ? host.routes.map(normalizeRoute) : [];
  // Route listeners live beside the app listeners: they are engine state, not
  // host state, so wx.rewriteRoute can mutate the event the listeners see.
  var routeListeners = {
    beforeAppRoute: [], appRoute: [], appRouteDone: [],
    beforePageLoad: [], afterPageLoad: [], beforePageUnload: [], afterPageUnload: []
  };
  var pendingRouteRewrite = null;
  var activeRoute = null;
  var routeSeq = 0;
  var FORBIDDEN = Object.create(null);
  FORBIDDEN["__proto__"] = 1;
  FORBIDDEN.prototype = 1;
  FORBIDDEN.constructor = 1;

  function post(kind, payload) { host.emit(JSON.stringify({ kind: kind, payload: payload })); }
  function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
  // Shape one bridge event as the WeChat event object. The bridge carries only
  // JSON data, so target/currentTarget/dataset/touches arrive as plain objects;
  // the methods cannot cross a JSON boundary and are added on this side.
  function normalizeEvent(raw) {
    var event = raw && typeof raw === "object" ? raw : {};
    var dataset = event.dataset && typeof event.dataset === "object" ? event.dataset : {};
    var current = event.currentTarget && typeof event.currentTarget === "object" ? event.currentTarget : null;
    if (!current) current = { id: "", dataset: dataset };
    if (!current.dataset || typeof current.dataset !== "object") current.dataset = dataset;
    var target = event.target && typeof event.target === "object" ? event.target : null;
    if (!target) target = current;
    if (!target.dataset || typeof target.dataset !== "object") target.dataset = dataset;
    event.target = target;
    event.currentTarget = current;
    event.dataset = dataset;
    event.detail = event.detail && typeof event.detail === "object" ? event.detail : {};
    event.touches = Array.isArray(event.touches) ? event.touches : [];
    event.changedTouches = Array.isArray(event.changedTouches) ? event.changedTouches : [];
    event.mark = event.mark && typeof event.mark === "object" ? event.mark : {};
    event.timeStamp = typeof event.timeStamp === "number" ? event.timeStamp : Date.now();
    event.preventDefault = function () { event.defaultPrevented = true; };
    event.stopPropagation = function () { event.propagationStopped = true; };
    return event;
  }
  function isTab(route) { return TAB_PAGES.indexOf(route) !== -1; }
  function normalizeRoute(value) {
    var text = String(value === undefined || value === null ? "" : value);
    return text.charAt(0) === "/" ? text.slice(1) : text;
  }
  function routeDeclared(route) {
    var normalized = normalizeRoute(route);
    if (!normalized) return false;
    if (ROUTE_PAGES.length > 0) return ROUTE_PAGES.indexOf(normalized) !== -1;
    return Object.prototype.hasOwnProperty.call(pageDefs, normalized);
  }
  function webviewId() {
    var top = stack[stack.length - 1];
    if (!top) return 0;
    var numeric = parseInt(String(top.pageId).slice(1), 10);
    return isFinite(numeric) ? numeric : 0;
  }
  function newRouteEventId() {
    routeSeq += 1;
    return "r" + routeSeq;
  }
  // One route event object. wx.onBeforeAppRoute receives this exact object,
  // so wx.rewriteRoute can change path/query in place before the host
  // acts on it.
  function routeEventContext(route, query, openType, routeEventId) {
    return {
      path: "/" + normalizeRoute(route),
      query: query && typeof query === "object" ? clone(query) : {},
      openType: String(openType || ""),
      webviewId: webviewId(),
      timeStamp: Date.now(),
      renderer: "webview",
      routeEventId: String(routeEventId || "") || newRouteEventId(),
      notFound: false
    };
  }
  function routeEventPayload(context) {
    return {
      path: context.path,
      query: clone(context.query || {}),
      openType: context.openType,
      webviewId: webviewId(),
      timeStamp: Date.now(),
      renderer: "webview",
      routeEventId: context.routeEventId,
      notFound: context.notFound === true
    };
  }
  function pageEventPayload(page, context) {
    return {
      page: page,
      path: "/" + normalizeRoute(page.route),
      query: clone(page.options || {}),
      openType: context.openType,
      routeEventId: context.routeEventId,
      componentFramework: "exparser"
    };
  }
  function fireRouteListeners(name, event) {
    var list = routeListeners[name];
    if (!list || list.length === 0) return;
    var snapshot = list.slice();
    for (var index = 0; index < snapshot.length; index += 1) {
      try { snapshot[index](event); } catch (error) { /* one listener cannot stop the route */ }
    }
  }
  function firePageEvent(name, page, context) {
    if (!context) return;
    fireRouteListeners(name, pageEventPayload(page, context));
  }
  // Run work with the route event that caused it, so page load/unload
  // listeners see the same event id as the app route listeners.
  function withRouteEvent(context, work) {
    var previous = activeRoute;
    activeRoute = context;
    try {
      return work();
    } finally {
      activeRoute = previous;
    }
  }
  // The route finished: appRoute now, appRouteDone after the page has had
  // its first paint (a zero-delay task, like onReady).
  function completeRouteEvent(context) {
    if (!context) return;
    fireRouteListeners("appRoute", routeEventPayload(context));
    nativeSetTimeout(function () {
      fireRouteListeners("appRouteDone", routeEventPayload(context));
    }, 0);
  }
  function decodeRouteQuery(text) {
    var query = {};
    if (!text) return query;
    var parts = String(text).split("&");
    var count = 0;
    for (var index = 0; index < parts.length; index += 1) {
      if (parts[index].length === 0) continue;
      count += 1;
      if (count > 32) return null;
      var equals = parts[index].indexOf("=");
      var key;
      var value;
      try {
        key = decodeURIComponent((equals === -1 ? parts[index] : parts[index].slice(0, equals)).replace(/\+/g, "%20"));
        value = equals === -1 ? "" : decodeURIComponent(parts[index].slice(equals + 1).replace(/\+/g, "%20"));
      } catch (error) {
        return null;
      }
      if (!key || key.length > 128 || value.length > 512) return null;
      if (Object.prototype.hasOwnProperty.call(query, key)) return null;
      query[key] = value;
    }
    return query;
  }
  function parseRoutePath(url) {
    var text = String(url === undefined || url === null ? "" : url);
    if (!text || text.length > 1024) return null;
    var mark = text.indexOf("?");
    var route = normalizeRoute(mark === -1 ? text : text.slice(0, mark));
    if (!route || route.length > 256) return null;
    var query = decodeRouteQuery(mark === -1 ? "" : text.slice(mark + 1));
    if (query === null) return null;
    return { route: route, query: query };
  }

  var COMPONENT_CAPABILITIES = ${JSON.stringify(CAN_I_USE_COMPONENTS)};
  var PROPERTY_VALUES = ${JSON.stringify(CAN_I_USE_PROPERTY_VALUES)};

  // The minimum engine (QuickJS / JavaScriptCore) may not ship atob/btoa. The
  // SDK defines them in pure JS so a package can depend on the documented
  // globals instead of the host's build flags. The host's own definitions win.
  function base64Encode(bytes) {
    var table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var output = "";
    for (var index = 0; index < bytes.length; index += 3) {
      var first = bytes[index];
      var second = index + 1 < bytes.length ? bytes[index + 1] : 0;
      var third = index + 2 < bytes.length ? bytes[index + 2] : 0;
      var chunk = (first << 16) | (second << 8) | third;
      output += table[(chunk >> 18) & 63] + table[(chunk >> 12) & 63] +
        (index + 1 < bytes.length ? table[(chunk >> 6) & 63] : "=") +
        (index + 2 < bytes.length ? table[chunk & 63] : "=");
    }
    return output;
  }
  function base64Decode(text) {
    var table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var clean = String(text).replace(/[^A-Za-z0-9+/=]/g, "");
    var bytes = [];
    for (var index = 0; index < clean.length; index += 4) {
      var first = table.indexOf(clean.charAt(index));
      var second = table.indexOf(clean.charAt(index + 1));
      var third = clean.charAt(index + 2) === "=" ? -1 : table.indexOf(clean.charAt(index + 2));
      var fourth = clean.charAt(index + 3) === "=" ? -1 : table.indexOf(clean.charAt(index + 3));
      if (first < 0 || second < 0) break;
      bytes.push(((first << 2) | (second >> 4)) & 255);
      if (third >= 0) bytes.push(((second << 4) | (third >> 2)) & 255);
      if (fourth >= 0) bytes.push(((third << 6) | fourth) & 255);
    }
    return bytes;
  }
  function bufferFromBase64(text) {
    var bytes = base64Decode(text);
    var buffer = new ArrayBuffer(bytes.length);
    var view = new Uint8Array(buffer);
    for (var index = 0; index < bytes.length; index += 1) view[index] = bytes[index];
    return buffer;
  }
  function binaryString(bytes) {
    var text = "";
    for (var index = 0; index < bytes.length; index += 1) text += String.fromCharCode(bytes[index]);
    return text;
  }
  function microtask(callback) {
    if (typeof globalThis.queueMicrotask === "function") globalThis.queueMicrotask(callback);
    else Promise.resolve().then(callback);
  }
  if (typeof globalThis.atob !== "function") {
    globalThis.atob = function (text) { return binaryString(base64Decode(text)); };
  }
  if (typeof globalThis.btoa !== "function") {
    globalThis.btoa = function (text) {
      var bytes = [];
      var source = String(text);
      for (var index = 0; index < source.length; index += 1) bytes.push(source.charCodeAt(index) & 255);
      return base64Encode(bytes);
    };
  }

  function applyPath(target, key, value) {
    // WeChat accepts "a.b", "list[1]" and "list[1].name". Normalize the
    // bracket form into the same dotted segments so both work in one code path.
    var parts = String(key)
      .replace(/\[([0-9]+)\]/g, ".$1")
      .split(".")
      .filter(function (part) { return part.length > 0; });
    if (parts.length === 0) return;
    var cursor = target;
    for (var index = 0; index < parts.length - 1; index += 1) {
      var part = parts[index];
      if (FORBIDDEN[part]) throw new Error("forbidden setData path");
      if (!cursor[part] || typeof cursor[part] !== "object") {
        // A numeric segment means an array: "list[1].name" on a missing list
        // should create [], not an object with a "1" key.
        cursor[part] = /^(0|[1-9][0-9]*)$/.test(parts[index + 1]) ? [] : {};
      }
      cursor = cursor[part];
    }
    var last = parts[parts.length - 1];
    if (FORBIDDEN[last]) throw new Error("forbidden setData path");
    cursor[last] = value;
  }

  // groupSetData batches the setData calls made inside one callback into a
  // single render update. The page data is still updated on every call, so
  // handlers inside the group read the values they just wrote.
  function groupSetData(target, callback, flush) {
    if (typeof callback !== "function") throw new Error("groupSetData needs a callback");
    if (target.__qchatGrouping) {
      callback();
      return { ok: true };
    }
    target.__qchatGrouping = true;
    try {
      callback();
    } finally {
      target.__qchatGrouping = false;
    }
    flush();
    return { ok: true };
  }

  function flushGroupedPage(page) {
    var patch = page.__qchatGroupPatch;
    if (!patch) return;
    var callbacks = page.__qchatGroupCallbacks || [];
    page.__qchatGroupPatch = null;
    page.__qchatGroupCallbacks = null;
    if (opened.has(page.pageId)) {
      post("page.setData", { pageId: page.pageId, patch: clone(patch), data: clone(page.data) });
    }
    for (var index = 0; index < callbacks.length; index += 1) {
      try { callbacks[index](); } catch (error) { /* one callback cannot stop the rest */ }
    }
  }

  function setData(patch, callback) {
    var page = stack[stack.length - 1];
    if (!page) throw new Error("setData without a page");
    if (!patch || typeof patch !== "object") throw new Error("setData needs an object");
    for (var key in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) applyPath(page.data, key, clone(patch[key]));
    }
    if (page.__qchatGrouping) {
      if (!page.__qchatGroupPatch) page.__qchatGroupPatch = {};
      for (var grouped in patch) {
        if (Object.prototype.hasOwnProperty.call(patch, grouped)) page.__qchatGroupPatch[grouped] = clone(patch[grouped]);
      }
      if (typeof callback === "function") {
        if (!page.__qchatGroupCallbacks) page.__qchatGroupCallbacks = [];
        page.__qchatGroupCallbacks.push(callback);
      }
      return { ok: true };
    }
    if (opened.has(page.pageId)) {
      post("page.setData", { pageId: page.pageId, patch: clone(patch), data: clone(page.data) });
    }
    if (typeof callback === "function") callback();
    return { ok: true };
  }

  globalThis.App = function (options) { app = options || {}; };
  globalThis.getApp = function () { return app; };
  globalThis.Page = function (options) {
    if (typeof host.currentRoute !== "string" || host.currentRoute.length === 0) throw new Error("Page() outside a page module");
    pageDefs[host.currentRoute] = options || {};
  };
  globalThis.Component = function (options) {
    if (typeof host.currentRoute !== "string" || host.currentRoute.length === 0) throw new Error("Component() outside a module");
    var merged = withBehaviors(options || {});
    // withBehaviors drops the list from the merged definition. Keep the
    // original identities so instance.hasBehavior() can answer, as WeChat does.
    Object.defineProperty(merged, "__qchatBehaviors", {
      enumerable: false,
      value: options && Array.isArray(options.behaviors) ? options.behaviors.slice() : [],
    });
    componentDefs[host.currentRoute] = merged;
  };
  globalThis.getCurrentPages = function () { return stack.slice(); };

  // Behavior() is identity: the object keeps its data/properties/methods and
  // Component() merges the list. A behavior may use another behavior, so the
  // merge walks the chain and lets the component win over its behaviors.
  globalThis.Behavior = function (options) {
    return options && typeof options === "object" ? options : {};
  };

  function mergeBehavior(def, behavior, seen) {
    if (!behavior || typeof behavior !== "object") return def;
    if (seen.indexOf(behavior) !== -1) return def;
    seen.push(behavior);
    var inner = behavior.behaviors;
    if (Array.isArray(inner)) {
      for (var index = 0; index < inner.length; index += 1) {
        mergeBehavior(def, inner[index], seen);
      }
    }
    var merge = function (field) {
      var source = behavior[field];
      if (!source || typeof source !== "object") return;
      var target = def[field] && typeof def[field] === "object" ? def[field] : {};
      for (var key in source) {
        if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
        if (field === "lifetimes" || field === "pageLifetimes") {
          var previous = target[key];
          var next = source[key];
          if (typeof previous === "function" && typeof next === "function" && previous !== next) {
            target[key] = (function (first, second) {
              return function () {
                first.apply(this, arguments);
                second.apply(this, arguments);
              };
            })(previous, next);
          } else if (target[key] === undefined) {
            target[key] = next;
          }
        } else {
          // A later behavior overrides an earlier one; the component's own
          // members are applied after the whole chain.
          target[key] = source[key];
        }
      }
      def[field] = target;
    };
    merge("data");
    merge("properties");
    merge("methods");
    merge("lifetimes");
    merge("pageLifetimes");
    if (!def.observers) def.observers = {};
    var observers = behavior.observers;
    if (observers && typeof observers === "object") {
      for (var observerKey in observers) {
        if (!Object.prototype.hasOwnProperty.call(observers, observerKey)) continue;
        // Every behavior's observer runs, in composition order.
        var previous = def.observers[observerKey];
        var next = observers[observerKey];
        if (typeof previous === "function" && previous !== next) {
          def.observers[observerKey] = (function (first, second) {
            return function () {
              first.apply(this, arguments);
              second.apply(this, arguments);
            };
          })(previous, next);
        } else if (previous === undefined) {
          def.observers[observerKey] = next;
        }
      }
    }
  }

  function withBehaviors(def) {
    var behaviors = def && def.behaviors;
    if (!Array.isArray(behaviors) || behaviors.length === 0) return def;
    var merged = {};
    for (var key in def) {
      if (Object.prototype.hasOwnProperty.call(def, key)) merged[key] = def[key];
    }
    merged.data = clone(def.data || {});
    merged.properties = clone(def.properties || {});
    merged.methods = {};
    merged.lifetimes = {};
    merged.pageLifetimes = {};
    merged.observers = {};
    // One seen list for the whole chain: a behavior reachable twice, directly
    // and through another behavior, is merged once.
    var seen = [];
    for (var index = 0; index < behaviors.length; index += 1) {
      mergeBehavior(merged, behaviors[index], seen);
    }
    // The component's own members override a behavior's members. Compose the
    // lifetime callbacks rather than dropping one.
    var compose = function (field) {
      var own = def[field];
      if (!own || typeof own !== "object") return;
      var target = merged[field];
      for (var name in own) {
        if (!Object.prototype.hasOwnProperty.call(own, name)) continue;
        var previous = target[name];
        var next = own[name];
        if (typeof previous === "function" && typeof next === "function" && previous !== next) {
          target[name] = (function (first, second) {
            return function () {
              first.apply(this, arguments);
              second.apply(this, arguments);
            };
          })(previous, next);
        } else {
          target[name] = next;
        }
      }
    };
    compose("methods");
    compose("lifetimes");
    compose("pageLifetimes");
    compose("observers");
    for (var dataKey in def.data || {}) {
      if (Object.prototype.hasOwnProperty.call(def.data, dataKey)) merged.data[dataKey] = def.data[dataKey];
    }
    for (var propKey in def.properties || {}) {
      if (Object.prototype.hasOwnProperty.call(def.properties, propKey)) merged.properties[propKey] = def.properties[propKey];
    }
    delete merged.behaviors;
    return merged;
  }

  // ------------------------------------------------------- components ----
  // A component instance belongs to the engine, never to the view. The host
  // asks for its data while it renders and delivers its methods back here.

  /** True when behavior is in the component's behavior chain, at any depth. */
  function ownsBehavior(def, behavior, seen) {
    var list = def && def.__qchatBehaviors;
    if (!Array.isArray(list) || list.length === 0) return false;
    var visited = seen || [];
    for (var index = 0; index < list.length; index += 1) {
      var candidate = list[index];
      if (candidate === behavior) return true;
      if (!candidate || typeof candidate !== "object" || visited.indexOf(candidate) !== -1) continue;
      visited.push(candidate);
      if (ownsBehavior(candidate, behavior, visited)) return true;
    }
    return false;
  }

  function propertySpec(def, name) {
    var properties = def && def.properties;
    if (!properties || !Object.prototype.hasOwnProperty.call(properties, name)) return null;
    var spec = properties[name];
    if (spec === null || spec === undefined) return null;
    if (typeof spec === "function") return { type: spec };
    if (typeof spec === "object") return spec;
    return null;
  }

  function coerceProperty(value, spec) {
    if (!spec || spec.type === undefined || spec.type === null) return clone(value);
    var type = spec.type;
    if (type === String) return value === undefined || value === null ? "" : String(value);
    if (type === Number) {
      var number = Number(value);
      return isFinite(number) ? number : 0;
    }
    if (type === Boolean) return Boolean(value);
    if (type === Object) {
      return value && typeof value === "object" && !Array.isArray(value) ? clone(value) : {};
    }
    if (type === Array) return Array.isArray(value) ? clone(value) : [];
    return clone(value);
  }

  function sameValue(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
  }

  function callLifecycle(def, instance, name, args) {
    var lifetimes = def && def.lifetimes;
    var callback = (lifetimes && typeof lifetimes[name] === "function" && lifetimes[name]) ||
      (typeof def[name] === "function" && def[name]) || null;
    if (callback) callback.apply(instance, args || []);
  }

  function runObserver(def, instance, name, next, previous) {
    var observer = null;
    var spec = propertySpec(def, name);
    if (spec) {
      if (typeof spec.observer === "function") observer = spec.observer;
      else if (typeof spec.observer === "string" && def.methods && typeof def.methods[spec.observer] === "function") {
        observer = def.methods[spec.observer];
      }
    }
    if (!observer && def.observers && typeof def.observers[name] === "function") observer = def.observers[name];
    if (!observer && def.observers && typeof def.observers["**"] === "function") observer = def.observers["**"];
    if (observer) observer.call(instance, next, previous);
  }

  /** observers: { "num, flag": fn } calls fn with every listed value. */
  function runMultiObservers(def, instance, changed) {
    var observers = def && def.observers;
    if (!observers || typeof observers !== "object") return;
    for (var key in observers) {
      if (!Object.prototype.hasOwnProperty.call(observers, key)) continue;
      if (key === "**" || key.indexOf(",") === -1 || typeof observers[key] !== "function") continue;
      var fields = [];
      var rawFields = key.split(",");
      for (var index = 0; index < rawFields.length; index += 1) {
        var field = rawFields[index].replace(/^\s+|\s+$/g, "");
        if (field.length > 0) fields.push(field);
      }
      var relevant = false;
      for (var fieldIndex = 0; fieldIndex < fields.length; fieldIndex += 1) {
        if (changed[fields[fieldIndex]]) relevant = true;
      }
      if (!relevant) continue;
      var values = [];
      for (var valueIndex = 0; valueIndex < fields.length; valueIndex += 1) {
        values.push(instance.data[fields[valueIndex]]);
      }
      var cacheKey = "__qchatObservers:" + key;
      if (instance[cacheKey] && JSON.stringify(instance[cacheKey]) === JSON.stringify(values)) continue;
      instance[cacheKey] = clone(values);
      observers[key].apply(instance, values);
    }
  }

  function selectorOf(instance) {
    var selector = "#" + (instance.id || "");
    return instance.id ? selector : "." + (String(instance.className || "").split(/\s+/)[0] || "");
  }

  function matchesInstance(instance, selector) {
    if (typeof selector !== "string" || selector.length === 0) return false;
    if (selector.charAt(0) === "#") return instance.id === selector.slice(1);
    if (selector.charAt(0) === ".") {
      var classes = String(instance.className || "").split(/\s+/);
      return classes.indexOf(selector.slice(1)) !== -1;
    }
    return instance.path === selector || instance.is === selector;
  }

  function selectComponents(pageId, selector, all) {
    var found = [];
    var prefix = String(pageId) + ":";
    for (var key in componentInstances) {
      if (!Object.prototype.hasOwnProperty.call(componentInstances, key)) continue;
      if (key.indexOf(prefix) !== 0) continue;
      var instance = componentInstances[key];
      if (matchesInstance(instance, selector)) {
        found.push(instance);
        if (!all) break;
      }
    }
    return all ? found : found[0] || null;
  }

  function pageIdOfComponentKey(key) {
    var index = String(key).indexOf(":");
    return index === -1 ? "" : String(key).slice(0, index);
  }

  /** "p1:0.2#c.1" -> "p1:0.2"; the expander marks each component boundary. */
  function parentComponentKey(key) {
    var index = String(key).lastIndexOf("#c");
    return index === -1 ? null : String(key).slice(0, index);
  }

  function ancestorComponentKeys(key) {
    var chain = [];
    var cursor = parentComponentKey(key);
    while (cursor !== null && chain.indexOf(cursor) === -1) {
      chain.push(cursor);
      cursor = parentComponentKey(cursor);
    }
    return chain;
  }

  /** Resolve "../test-item/test-item" against the declaring component's path. */
  function resolveRelationPath(basePath, relative) {
    var raw = String(relative || "").replace(/^\.\//, "").replace(/^\//, "");
    if (raw.length === 0) return "";
    var segments = String(basePath).split("/");
    segments.pop();
    var parts = raw.split("/");
    for (var index = 0; index < parts.length; index += 1) {
      var part = parts[index];
      if (part === "" || part === ".") continue;
      if (part === "..") segments.pop();
      else segments.push(part);
    }
    return segments.join("/");
  }

  function relationList(def, basePath) {
    var relations = def && def.relations;
    if (!relations || typeof relations !== "object") return [];
    var list = [];
    for (var key in relations) {
      if (!Object.prototype.hasOwnProperty.call(relations, key)) continue;
      var relation = relations[key] || {};
      list.push({ key: key, path: resolveRelationPath(basePath, key), relation: relation });
    }
    return list;
  }

  function relationOptions(instance, otherPath) {
    var def = componentDefs[instance.path] || {};
    var list = relationList(def, instance.path);
    for (var index = 0; index < list.length; index += 1) {
      if (list[index].path === otherPath) return list[index].relation;
    }
    return null;
  }

  function relate(left, right, relation) {
    left.__qchatLinked = left.__qchatLinked || Object.create(null);
    right.__qchatLinked = right.__qchatLinked || Object.create(null);
    if (left.__qchatLinked[right.key]) return;
    left.__qchatLinked[right.key] = { instance: right, relation: relation };
    right.__qchatLinked[left.key] = { instance: left, relation: relation };
    if (typeof relation.linked === "function") relation.linked.call(left, right);
    // The related component may declare its own relation too; its linked
    // callback runs when the pair is made, whichever side mounted first.
    var peer = relationOptions(right, left.path);
    if (peer && peer !== relation && typeof peer.linked === "function") peer.linked.call(right, left);
  }

  function linkRelations(instance) {
    var def = componentDefs[instance.path] || {};
    var list = relationList(def, instance.path);
    for (var index = 0; index < list.length; index += 1) {
      var entry = list[index];
      var options = entry.relation;
      if (options.type === "parent") {
        var chain = ancestorComponentKeys(instance.key);
        for (var cursor = 0; cursor < chain.length; cursor += 1) {
          var parent = componentInstances[chain[cursor]];
          if (parent && parent.path === entry.path) {
            relate(instance, parent, options);
            break;
          }
        }
        continue;
      }
      // A child relation links every component the instance already contains.
      for (var key in componentInstances) {
        if (!Object.prototype.hasOwnProperty.call(componentInstances, key)) continue;
        var child = componentInstances[key];
        if (child === instance || child.path !== entry.path) continue;
        if (ancestorComponentKeys(child.key).indexOf(instance.key) === -1) continue;
        relate(instance, child, options);
      }
    }
  }

  function unlinkRelations(instance) {
    var linked = instance.__qchatLinked;
    if (!linked) return;
    for (var key in linked) {
      if (!Object.prototype.hasOwnProperty.call(linked, key)) continue;
      var entry = linked[key];
      var other = entry.instance;
      if (other) {
        if (other.__qchatLinked) delete other.__qchatLinked[instance.key];
        var own = entry.relation;
        if (typeof own.unlinked === "function") own.unlinked.call(instance, other);
        var peer = relationOptions(other, instance.path);
        if (peer && peer !== own && typeof peer.unlinked === "function") peer.unlinked.call(other, instance);
      }
    }
    instance.__qchatLinked = Object.create(null);
  }

  function relationNodes(instance, relative) {
    var path = resolveRelationPath(instance.path, relative);
    var found = [];
    var linked = instance.__qchatLinked;
    if (!linked) return found;
    for (var key in linked) {
      if (!Object.prototype.hasOwnProperty.call(linked, key)) continue;
      var other = linked[key].instance;
      if (other && other.path === path) found.push(other);
    }
    return found;
  }

  function mountComponent(message) {
    var key = message && message.key;
    var path = message && message.path;
    if (typeof key !== "string" || key.length === 0 || typeof path !== "string" || path.length === 0) {
      return { ok: false, code: "API_INVALID_ARGUMENT", message: "A component mount needs a key and a path." };
    }
    var def = componentDefs[path];
    if (!def) return { ok: false, code: "COMPONENT_UNSUPPORTED", message: "No Component() definition for " + path };
    var created = false;
    var pageId = pageIdOfComponentKey(key);
    var instance = componentInstances[key];
    if (!instance) {
      created = true;
      instance = {
        key: key,
        path: path,
        is: path,
        id: typeof message.id === "string" ? message.id : "",
        className: typeof message.className === "string" ? message.className : "",
        data: clone(def.data || {}),
        properties: {},
        dataset: {},
      };
      instance.setData = function (patch) {
        if (!patch || typeof patch !== "object") throw new Error("setData needs an object");
        for (var name in patch) {
          if (Object.prototype.hasOwnProperty.call(patch, name)) applyPath(instance.data, name, clone(patch[name]));
        }
        if (instance.__qchatGrouping) {
          instance.__qchatGroupDirty = true;
          return { ok: true };
        }
        if (!instance.__mounting) {
          post("component.setData", { key: instance.key, path: instance.path, data: clone(instance.data) });
        }
        return { ok: true };
      };
      instance.groupSetData = function (callback) {
        return groupSetData(instance, callback, function () {
          if (!instance.__qchatGroupDirty) return;
          instance.__qchatGroupDirty = false;
          if (instance.__mounting) return;
          post("component.setData", { key: instance.key, path: instance.path, data: clone(instance.data) });
        });
      };
      instance.triggerEvent = function (name, detail) {
        if (typeof name !== "string" || !/^[a-z][a-z0-9:_-]*$/i.test(name)) {
          throw new Error("triggerEvent needs an event name");
        }
        post("component.event", { key: instance.key, name: name, detail: clone(detail === undefined ? {} : detail) });
        return { ok: true };
      };
      instance.selectComponent = function (selector) {
        return selectComponents(pageId, selector, false);
      };
      instance.selectAllComponents = function (selector) {
        return selectComponents(pageId, selector, true);
      };
      instance.getRelationNodes = function (relative) {
        return relationNodes(instance, relative);
      };
      instance.createSelectorQuery = function () {
        return wx.createSelectorQuery();
      };
      instance.createMediaQueryObserver = function (observerOptions) {
        return wx.createMediaQueryObserver(instance, observerOptions);
      };
      instance.getPageId = function () {
        return pageId;
      };
      instance.selectOwnerComponent = function () {
        var ownerKey = parentComponentKey(key);
        return ownerKey !== null && componentInstances[ownerKey] ? componentInstances[ownerKey] : null;
      };
      instance.hasBehavior = function (behavior) {
        return ownsBehavior(def, behavior);
      };
      componentInstances[key] = instance;
      // Component methods belong to the instance too, so an instance can call
      // this.onTap() from another method and from a lifetime, as the docs show.
      var methods = def.methods && typeof def.methods === "object" ? def.methods : {};
      for (var method in methods) {
        if (Object.prototype.hasOwnProperty.call(methods, method) &&
          typeof methods[method] === "function" &&
          !Object.prototype.hasOwnProperty.call(instance, method)) {
          instance[method] = methods[method];
        }
      }
    } else {
      if (typeof message.id === "string") instance.id = message.id;
      if (typeof message.className === "string") instance.className = message.className;
    }

    var incoming = message.props && typeof message.props === "object" ? message.props : {};
    var names = Object.create(null);
    var declared = def.properties && typeof def.properties === "object" ? def.properties : {};
    var name;
    for (name in declared) if (Object.prototype.hasOwnProperty.call(declared, name)) names[name] = 1;
    for (name in incoming) if (Object.prototype.hasOwnProperty.call(incoming, name)) names[name] = 1;

    var changed = Object.create(null);
    for (name in names) {
      var spec = propertySpec(def, name);
      var raw = Object.prototype.hasOwnProperty.call(incoming, name) ? incoming[name] : undefined;
      var next = raw === undefined && spec && spec.value !== undefined
        ? clone(spec.value)
        : coerceProperty(raw, spec);
      var previous = instance.properties[name];
      if (!sameValue(previous, next)) {
        instance.properties[name] = clone(next);
        instance.data[name] = clone(next);
        changed[name] = 1;
        if (!created) runObserver(def, instance, name, next, previous);
      }
    }

    if (created) {
      instance.__mounting = true;
      try {
        callLifecycle(def, instance, "created");
        runMultiObservers(def, instance, changed);
        callLifecycle(def, instance, "attached");
        callLifecycle(def, instance, "ready");
      } finally {
        delete instance.__mounting;
      }
      linkRelations(instance);
    } else {
      runMultiObservers(def, instance, changed);
    }
    return { ok: true, data: clone(instance.data), created: created };
  }

  function deliverComponent(message) {
    var key = message && message.key;
    var instance = typeof key === "string" ? componentInstances[key] : null;
    if (!instance) return { ok: false, code: "BRIDGE_PAGE_CLOSED" };
    var def = componentDefs[instance.path] || {};
    var methods = def.methods && typeof def.methods === "object" ? def.methods : {};
    var handler = message && message.handler;
    if (typeof handler !== "string" || typeof methods[handler] !== "function") {
      return { ok: false, code: "BRIDGE_UNKNOWN_METHOD" };
    }
    try {
      methods[handler].call(instance, normalizeEvent(message.event || {}));
    } catch (cause) {
      // WeChat routes a component method failure to its error lifetime, then
      // still reports the original error to the caller.
      try { callLifecycle(def, instance, "error", [cause]); } catch (ignored) { /* the first error wins */ }
      throw cause;
    }
    return { ok: true };
  }

  function unmountComponent(key) {
    var instance = typeof key === "string" ? componentInstances[key] : null;
    if (!instance) return { ok: true };
    var def = componentDefs[instance.path] || {};
    unlinkRelations(instance);
    callLifecycle(def, instance, "detached");
    delete componentInstances[key];
    return { ok: true };
  }

  globalThis.__qchatComponentMount = function (json) {
    return mountComponent(JSON.parse(String(json)));
  };
  globalThis.__qchatComponentDeliver = function (json) {
    return deliverComponent(JSON.parse(String(json)));
  };
  globalThis.__qchatComponentUnmount = function (key) {
    return unmountComponent(key);
  };
  globalThis.__qchatComponentUnmountPage = function (pageId) {
    var prefix = String(pageId) + ":";
    var keys = [];
    for (var key in componentInstances) if (key.indexOf(prefix) === 0) keys.push(key);
    for (var index = 0; index < keys.length; index += 1) unmountComponent(keys[index]);
    return { ok: true, removed: keys.length };
  };
  globalThis.__qchatSetData = setData;

  // The only path from page logic to a host API. The host answers by calling
  // __qchatResponse with the same id; an unknown id is rejected, never guessed.
  globalThis.__qchatCall = function (method, params) {
    return new Promise(function (resolve, reject) {
      callSeq += 1;
      var id = "s" + callSeq;
      calls[id] = { resolve: resolve, reject: reject, method: method };
      post("bridge.request", { id: id, method: method, params: params || {} });
    });
  };
  globalThis.__qchatResponse = function (json) {
    var message = JSON.parse(String(json));
    var entry = message && calls[message.id];
    if (!entry) return { ok: false, code: "BRIDGE_INVALID_MESSAGE" };
    delete calls[message.id];
    if (message.ok) entry.resolve(message.result);
    else entry.reject(message.error || { code: "API_FAILED", message: "The API call failed." });
    return { ok: true };
  };
  globalThis.__qchatRejectCalls = function () {
    for (var id in calls) {
      calls[id].reject({ code: "BRIDGE_PAGE_CLOSED", message: "The page is closed." });
    }
    calls = Object.create(null);
    tasks = Object.create(null);
    return { ok: true };
  };

  // ------------------------------------------------------------- tasks ----
  function taskHandlers() {
    return Object.create(null);
  }

  function registerTask(kind, task, handlers) {
    taskSeq[kind] += 1;
    var taskId = kind + taskSeq[kind];
    tasks[taskId] = { kind: kind, task: task, handlers: handlers };
    return taskId;
  }

  function taskAddListener(handlers, name, callback) {
    if (typeof callback !== "function") return;
    if (!handlers[name]) handlers[name] = [];
    if (handlers[name].indexOf(callback) === -1) handlers[name].push(callback);
  }

  function taskRemoveListener(handlers, name, callback) {
    var list = handlers[name];
    if (!list) return;
    if (callback === undefined) {
      delete handlers[name];
      return;
    }
    var index = list.indexOf(callback);
    if (index !== -1) list.splice(index, 1);
  }

  function installTaskListeners(task, handlers, names) {
    for (var index = 0; index < names.length; index += 1) {
      (function (name) {
        var suffix = name.charAt(0).toUpperCase() + name.slice(1);
        task["on" + suffix] = function (callback) {
          taskAddListener(handlers, name, callback);
        };
        task["off" + suffix] = function (callback) {
          taskRemoveListener(handlers, name, callback);
        };
      })(names[index]);
    }
  }

  function taskCall(method, params, options, kind) {
    var handlers = taskHandlers();
    var task = { taskId: "" };
    var taskId = registerTask(kind, task, handlers);
    task.taskId = taskId;
    // Every task exposes a progress listener list; off without a callback drops
    // all listeners, matching WeChat. The method suffix is ProgressUpdate
    // while the event key stays progress.
    task.onProgressUpdate = function (callback) { taskAddListener(handlers, "progress", callback); };
    task.offProgressUpdate = function (callback) { taskRemoveListener(handlers, "progress", callback); };
    if (kind === "r") {
      // RequestTask: response headers and chunked bodies are pushed through the
      // same task channel as progress events. Chunk events only arrive when the
      // page asked for enableChunked, like WeChat. Header and chunk listeners
      // are lists, matching the WeChat task surface where more than one
      // callback can subscribe.
      installTaskListeners(task, handlers, ["headersReceived", "chunkReceived"]);
    } else if (kind === "u" || kind === "d") {
      // Upload and download report response headers on the same task channel.
      installTaskListeners(task, handlers, ["headersReceived"]);
    }
    task.abort = function (opts) {
      var entry = tasks[taskId];
      if (!entry) return;
      delete tasks[taskId];
      asyncCall("qchat.task", { taskId: taskId, op: "abort" }, opts);
    };
    params.taskId = taskId;
    // A task API reports through success/fail, not through the returned
    // Promise, so the rejection is marked handled here. A finished transfer no
    // longer needs a task entry; aborting it afterwards is a no-op.
    asyncCall(method, params, options).then(
      function () { delete tasks[taskId]; },
      function () { delete tasks[taskId]; },
    );
    return task;
  }

  function socketCall(options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = { url: requiredString(opts, "url") };
    if (opts.header !== undefined) params.header = clone(opts.header);
    if (opts.protocols !== undefined) params.protocols = clone(opts.protocols);
    if (opts.timeout !== undefined) params.timeout = opts.timeout;
    var handlers = taskHandlers();
    var task = { taskId: "" };
    var taskId = registerTask("w", task, handlers);
    task.taskId = taskId;
    task.onOpen = function (callback) { if (typeof callback === "function") handlers.open = callback; };
    task.onMessage = function (callback) { if (typeof callback === "function") handlers.message = callback; };
    task.onClose = function (callback) { if (typeof callback === "function") handlers.close = callback; };
    task.onError = function (callback) { if (typeof callback === "function") handlers.error = callback; };
    task.send = function (sendOptions) {
      var send = sendOptions && typeof sendOptions === "object" ? sendOptions : {};
      var payload = { taskId: taskId, op: "send" };
      if (send.data !== undefined) payload.data = send.data;
      return asyncCall("qchat.task", payload, send);
    };
    task.close = function (closeOptions) {
      var close = closeOptions && typeof closeOptions === "object" ? closeOptions : {};
      var payload = { taskId: taskId, op: "close" };
      if (close.code !== undefined) payload.code = close.code;
      if (close.reason !== undefined) payload.reason = close.reason;
      delete tasks[taskId];
      return asyncCall("qchat.task", payload, close);
    };
    params.taskId = taskId;
    // A failed connection ends the task; a successful one keeps it open.
    asyncCall("wx.connectSocket", params, opts).then(null, function () { delete tasks[taskId]; });
    return task;
  }

  // ------------------------------------------------------- raw sockets ----
  function installListeners(task, handlers, names) {
    function install(name) {
      var suffix = name.charAt(0).toUpperCase() + name.slice(1);
      task["on" + suffix] = function (callback) {
        if (typeof callback !== "function") return;
        if (!handlers[name]) handlers[name] = [];
        if (handlers[name].indexOf(callback) === -1) handlers[name].push(callback);
      };
      task["off" + suffix] = function (callback) {
        var list = handlers[name];
        if (!list) return;
        if (callback === undefined) {
          delete handlers[name];
          return;
        }
        var index = list.indexOf(callback);
        if (index !== -1) list.splice(index, 1);
      };
    }
    for (var index = 0; index < names.length; index += 1) install(names[index]);
  }

  function rawSocketCall(socket, method, op, params, options) {
    var payload = { socketId: socket.taskId, op: op };
    if (params) {
      for (var key in params) {
        if (params[key] !== undefined) payload[key] = params[key];
      }
    }
    var opts = options && typeof options === "object" ? options : {};
    return Promise.resolve(socket.__ready).then(function () {
      return asyncCall(method, payload, opts);
    });
  }

  function udpSend(task, options) {
    var opts = options && typeof options === "object" ? options : {};
    var bytes = bytesOf(opts.message);
    if (bytes.length === 0) {
      throw { code: "API_INVALID_ARGUMENT", message: "message must be a non-empty ArrayBuffer." };
    }
    var params = { message: base64Encode(bytes) };
    if (opts.address !== undefined) params.address = opts.address;
    if (opts.port !== undefined) params.port = opts.port;
    if (opts.setBroadcast !== undefined) params.setBroadcast = opts.setBroadcast;
    return rawSocketCall(task, "qchat.udp", "send", params, opts);
  }

  globalThis.__qchatTaskEvent = function (taskId, event, json) {
    var entry = tasks[String(taskId)];
    if (!entry) return { ok: false, code: "BRIDGE_PAGE_CLOSED" };
    var data = json ? JSON.parse(String(json)) : {};
    // A chunk crosses the bridge as base64; the page receives the ArrayBuffer
    // WeChat documents for onChunkReceived.
    if (event === "chunkReceived" && data && typeof data.data === "string") {
      var bytes = base64Decode(data.data);
      var buffer = new ArrayBuffer(bytes.length);
      var view = new Uint8Array(buffer);
      for (var offset = 0; offset < bytes.length; offset += 1) view[offset] = bytes[offset];
      data = { data: buffer };
    }
    // TCP and UDP messages always arrive as bytes; the bridge carries them as
    // base64, and the page receives the ArrayBuffer WeChat documents.
    if ((entry.kind === "t" || entry.kind === "p") && data && typeof data.message === "string") {
      data.message = bufferFromBase64(data.message);
    }
    // The audio player reports the clock through events; the page reads the
    // same values back from the context object, like WeChat's InnerAudioContext.
    if ((entry.kind === "a" || entry.kind === "b") && data) {
      var audio = entry.task;
      if (typeof data.duration === "number") audio.duration = data.duration;
      if (typeof data.currentTime === "number") audio.currentTime = data.currentTime;
      if (typeof data.buffered === "number") audio.buffered = data.buffered;
      if (event === "play") audio.paused = false;
      else if (event === "pause" || event === "stop" || event === "ended") audio.paused = true;
    }
    var handler = entry.handlers[String(event)];
    // close ends a task; a TCP, UDP or audio error is reported without ending
    // the object, matching the task surface where onError is informational.
    if (
      event === "close" ||
      (event === "error" && entry.kind !== "t" && entry.kind !== "p" && entry.kind !== "a" && entry.kind !== "b")
    ) {
      delete tasks[String(taskId)];
    }
    if (typeof handler === "function") {
      try {
        handler.call(entry.task, data);
      } catch (error) {
        // A task listener must not break the host notification.
      }
    } else if (handler && typeof handler.length === "number") {
      for (var index = 0; index < handler.length; index += 1) {
        try {
          handler[index].call(entry.task, data);
        } catch (error) {
          // One listener cannot stop the rest.
        }
      }
    }
    return { ok: true };
  };

  function findPage(pageId) {
    for (var index = stack.length - 1; index >= 0; index -= 1) {
      if (stack[index].pageId === pageId) return index;
    }
    return -1;
  }

  function pageOptions(page) { return pageDefs[page.route] || {}; }

  function unload(page) {
    var options = pageOptions(page);
    firePageEvent("beforePageUnload", page, activeRoute);
    if (typeof options.onHide === "function") options.onHide.call(page);
    if (typeof options.onUnload === "function") options.onUnload.call(page);
    opened.delete(page.pageId);
    post("page.close", { pageId: page.pageId, route: page.route });
    firePageEvent("afterPageUnload", page, activeRoute);
  }

  function routeFromUrl(url) {
    var text = String(url || "").replace(/^\//, "");
    var mark = text.indexOf("?");
    return mark === -1 ? text : text.slice(0, mark);
  }

  function createEventChannel() {
    var listeners = Object.create(null);
    var channel = {};
    // The peer link and the delivery hook are non-enumerable: page data and
    // getCurrentPages() are serialised, and a circular peer must never make
    // them unserialisable. The public methods stay ordinary properties.
    Object.defineProperty(channel, "__qchatPeer", { value: null, writable: true, enumerable: false });
    channel.on = function (name, callback) {
      if (typeof callback !== "function") return channel;
      var list = listeners[name] || (listeners[name] = []);
      if (list.indexOf(callback) === -1) list.push(callback);
      return channel;
    };
    channel.once = function (name, callback) {
      if (typeof callback !== "function") return channel;
      function once() {
        channel.off(name, once);
        callback.apply(null, arguments);
      }
      return channel.on(name, once);
    };
    channel.off = function (name, callback) {
      var list = listeners[name];
      if (!list) return channel;
      if (callback === undefined) {
        delete listeners[name];
        return channel;
      }
      var index = list.indexOf(callback);
      if (index !== -1) list.splice(index, 1);
      return channel;
    };
    channel.emit = function (name, data) {
      var peer = channel.__qchatPeer;
      if (peer) peer.__qchatDeliver(name, clone(data));
      return channel;
    };
    channel.__qchatDeliver = function (name, data) {
      var list = (listeners[name] || []).slice();
      for (var index = 0; index < list.length; index += 1) {
        try { list[index](clone(data)); } catch (error) { /* one listener cannot stop the rest */ }
      }
    };
    return channel;
  }

  function eventChannelPair() {
    var opener = createEventChannel();
    var target = createEventChannel();
    opener.__qchatPeer = target;
    target.__qchatPeer = opener;
    return { opener: opener, target: target };
  }

  var pendingChannels = Object.create(null);

  function pageIntersectionObserver(options) {
    var observer = {};
    var targets = [];
    var relative = { kind: "viewport", selector: "", margins: {} };
    var scheduled = false;
    function queryRect(selector) {
      return asyncCall("qchat.query", { selector: selector, all: false, fields: { rect: true, size: true } })
        .then(function (reply) {
          var items = reply && Array.isArray(reply.items) ? reply.items : [];
          return items.length > 0 ? items[0] : null;
        }, function () {
          return null;
        });
    }
    function windowSize() {
      try {
        return syncCall("wx.getWindowInfo", {});
      } catch (error) {
        return {};
      }
    }
    function measure() {
      scheduled = false;
      var win = windowSize();
      var viewport = {
        left: 0,
        top: 0,
        right: Number(win.windowWidth) || 0,
        bottom: Number(win.windowHeight) || 0
      };
      var relativeQuery = relative.kind === "selector" && relative.selector
        ? queryRect(relative.selector)
        : Promise.resolve(null);
      relativeQuery.then(function (relativeRect) {
        var frame = relative.kind === "selector" && relativeRect
          ? {
            left: relativeRect.left,
            top: relativeRect.top,
            right: relativeRect.right,
            bottom: relativeRect.bottom
          }
          : viewport;
        for (var index = 0; index < targets.length; index += 1) {
          (function (target) {
            queryRect(target.selector).then(function (rect) {
              var detail = {
                intersectionRatio: 0,
                intersectionRect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
                boundingClientRect: rect || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
                relativeRect: frame,
                time: Date.now()
              };
              if (rect) {
                var left = Math.max(rect.left, frame.left);
                var top = Math.max(rect.top, frame.top);
                var right = Math.min(rect.right, frame.right);
                var bottom = Math.min(rect.bottom, frame.bottom);
                var width = Math.max(0, right - left);
                var height = Math.max(0, bottom - top);
                var area = Math.max(1, Number(rect.width) * Number(rect.height));
                var ratio = Math.min(1, (width * height) / area);
                detail.intersectionRatio = ratio;
                detail.intersectionRect = { left: left, top: top, right: right, bottom: bottom, width: width, height: height };
              }
              try { target.callback(detail); } catch (error) { /* observed callback */ }
            });
          })(targets[index]);
        }
      });
    }
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      microtask(measure);
    }
    observer.relativeToViewport = function (margins) {
      relative = { kind: "viewport", selector: "", margins: margins || {} };
      schedule();
      return observer;
    };
    observer.relativeTo = function (selector, margins) {
      relative = { kind: "selector", selector: String(selector || ""), margins: margins || {} };
      schedule();
      return observer;
    };
    observer.observe = function (selector, callback) {
      if (typeof callback !== "function") return observer;
      targets.push({ selector: String(selector || ""), callback: callback });
      schedule();
      return observer;
    };
    observer.disconnect = function () {
      targets.length = 0;
      return observer;
    };
    if (options && typeof options === "object") {
      if (options.initialRatio !== undefined || options.thresholds !== undefined) {
        // The View Runtime reports one measurement per observe(); thresholds
        // that depend on a live scroll loop are not part of this version.
      }
    }
    return observer;
  }

  function openPage(route, query, pageId, hidePrevious, config) {
    var openedAt = performanceNow();
    var options = pageDefs[route];
    if (!options) return { ok: false, code: "NAVIGATION_INVALID_ROUTE" };
    if (stack.length >= MAX_STACK) return { ok: false, code: "NAVIGATION_STACK_LIMIT" };
    if (hidePrevious !== false) {
      var previous = stack[stack.length - 1];
      if (previous && typeof pageOptions(previous).onHide === "function") pageOptions(previous).onHide.call(previous);
    }
    var page = {
      pageId: pageId,
      route: route,
      options: clone(query || {}),
      config: config && typeof config === "object" ? clone(config) : {},
      data: clone(options.data || {})
    };
    var channel = pendingChannels[route];
    delete pendingChannels[route];
    page.__qchatOpenerChannel = channel ? channel.target : createEventChannel();
    // WeChat gives the page instance its own methods, so onLoad can call
    // this.refresh(). The lifecycle callbacks still come from pageDefs, so a
    // module that overwrites a page does not change the instance identity.
    for (var member in options) {
      if (Object.prototype.hasOwnProperty.call(options, member) &&
        typeof options[member] === "function" &&
        !Object.prototype.hasOwnProperty.call(page, member)) {
        page[member] = options[member];
      }
    }
    page.setData = setData;
    page.groupSetData = function (callback) {
      return groupSetData(page, callback, function () { flushGroupedPage(page); });
    };
    page.getPageId = function () { return pageId; };
    page.getOpenerEventChannel = function () { return page.__qchatOpenerChannel; };
    page.createSelectorQuery = function () { return wx.createSelectorQuery(); };
    page.createIntersectionObserver = function (observerOptions) { return pageIntersectionObserver(observerOptions); };
    page.createMediaQueryObserver = function (observerOptions) { return wx.createMediaQueryObserver(page, observerOptions); };
    page.selectComponent = function (selector) { return selectComponents(pageId, selector, false); };
    page.selectAllComponents = function (selector) { return selectComponents(pageId, selector, true); };
    stack.push(page);
    // WeChat exposes the state the last exit saved as this.exitState on the
    // page it restores. Only the first page of a launch receives it.
    if (stack.length === 1) {
      if (launchExitState !== null && launchExitState.route === route) {
        page.exitState = clone(launchExitState.data);
      }
      launchExitState = null;
    }
    firePageEvent("beforePageLoad", page, activeRoute);
    try {
      if (typeof options.onLoad === "function") options.onLoad.call(page, clone(query || {}));
      if (typeof options.onShow === "function") options.onShow.call(page);
    } catch (cause) {
      stack.pop();
      throw cause;
    }
    firePageEvent("afterPageLoad", page, activeRoute);
    post("page.open", { pageId: pageId, route: route, data: clone(page.data) });
    opened.add(pageId);
    // onReady runs after the first render. The host handles page.open
    // synchronously, so a zero-delay task is after the page is on screen.
    nativeSetTimeout(function () {
      if (!opened.has(pageId)) return;
      page.__qchatReady = true;
      if (typeof options.onReady === "function") options.onReady.call(page);
      recordPerformance("firstRender", "render", openedAt, Math.max(0, performanceNow() - openedAt), {
        path: "/" + normalizeRoute(route)
      });
      notifyPageLifetimes(pageId, "show");
    }, 0);
    return { ok: true, pageId: pageId, data: clone(page.data) };
  }

  function notifyPageLifetimes(pageId, name) {
    var prefix = String(pageId) + ":";
    for (var key in componentInstances) {
      if (!Object.prototype.hasOwnProperty.call(componentInstances, key)) continue;
      if (key.indexOf(prefix) !== 0) continue;
      var instance = componentInstances[key];
      var def = componentDefs[instance.path] || {};
      var lifetimes = def.pageLifetimes;
      var callback = lifetimes && typeof lifetimes[name] === "function" ? lifetimes[name] : null;
      if (callback) {
        try { callback.call(instance); } catch (error) { /* one component cannot stop the rest */ }
      }
    }
  }

  // Shape the context the host passes for one route event; a missing context
  // still gets an id, so every page load has a matching app route event.
  function routeFromHost(json, route, query, openType) {
    var raw = json && typeof json === "object" ? json : {};
    var path = typeof raw.path === "string" && raw.path.length > 0 ? raw.path : route;
    var values = raw.query && typeof raw.query === "object" ? raw.query : query;
    var kind = typeof raw.openType === "string" && raw.openType.length > 0 ? raw.openType : openType;
    return routeEventContext(path, values, kind, typeof raw.routeEventId === "string" ? raw.routeEventId : "");
  }

  // One navigation entry per route change, measured from the host call to the
  // end of the stack change. pageId/referrerPageId are omitted because QChat
  // page ids are strings while WeChat reports numbers.
  function recordRoutePerformance(started, referrer, route, navigationType) {
    recordPerformance("route", "navigation", started, Math.max(0, performanceNow() - started), {
      path: "/" + normalizeRoute(route),
      referrerPath: referrer ? "/" + normalizeRoute(referrer.route) : undefined,
      navigationStart: started,
      navigationType: navigationType
    });
  }

  globalThis.__qchatOpenPage = function (route, query, pageId, config, routeContext) {
    var event = routeFromHost(routeContext, route, query, "appLaunch");
    return withRouteEvent(event, function () {
      var result = openPage(route, query, pageId, undefined, config);
      if (result.ok) {
        completeRouteEvent(event);
        if (!appLaunchRecorded) {
          appLaunchRecorded = true;
          recordPerformance("appLaunch", "navigation", 0, launchCompletedAt, {
            path: "/" + normalizeRoute(route),
            navigationStart: 0,
            navigationType: "appLaunch"
          });
        }
      }
      return result;
    });
  };

  // One primitive for every navigation API. The host allocates the page id and
  // loads the page module before calling this; the engine owns lifecycle and the
  // stack, and reports each change as a page.* message.
  function navigateInternal(kind, route, query, pageId, config) {
    if (kind === "open") return openPage(route, query, pageId, undefined, config);
    if (!pageDefs[route]) return { ok: false, code: "NAVIGATION_INVALID_ROUTE" };

    if (kind === "redirect") {
      if (stack.length === 0) return { ok: false, code: "NAVIGATION_INVALID_ROUTE" };
      unload(stack.pop());
      return openPage(route, query, pageId, false, config);
    }

    if (kind === "reLaunch") {
      while (stack.length > 0) unload(stack.pop());
      return openPage(route, query, pageId, undefined, config);
    }

    if (kind === "switchTab") {
      if (!isTab(route)) return { ok: false, code: "NAVIGATION_NO_TAB_BAR" };
      var existing = -1;
      for (var index = 0; index < stack.length; index += 1) if (stack[index].route === route) existing = index;
      if (existing === -1) {
        while (stack.length > 0) unload(stack.pop());
        return openPage(route, {}, pageId, undefined, config);
      }
      var target = stack[existing];
      for (var cursor = stack.length - 1; cursor >= 0; cursor -= 1) {
        if (cursor !== existing) unload(stack[cursor]);
      }
      stack = [target];
      if (typeof pageOptions(target).onShow === "function") pageOptions(target).onShow.call(target);
      post("page.show", { pageId: target.pageId, route: target.route, data: clone(target.data) });
      return { ok: true, pageId: target.pageId, data: clone(target.data) };
    }

    return { ok: false, code: "NAVIGATION_INVALID_ROUTE" };
  }

  globalThis.__qchatNavigate = function (kind, route, query, pageId, config, routeContext) {
    var openType = kind === "open" ? "navigateTo"
      : kind === "redirect" ? "redirectTo"
        : kind === "reLaunch" ? "reLaunch" : "switchTab";
    var event = routeFromHost(routeContext, route, query, openType);
    var started = performanceNow();
    var referrer = stack.length > 0 ? { route: stack[stack.length - 1].route } : null;
    return withRouteEvent(event, function () {
      var result = navigateInternal(kind, route, query, pageId, config);
      if (result.ok) {
        completeRouteEvent(event);
        var top = stack[stack.length - 1];
        if (top) recordRoutePerformance(started, referrer, top.route, openType);
      }
      return result;
    });
  };

  globalThis.__qchatBack = function (delta, routeEventId) {
    var count = Math.max(1, Number(delta) || 1);
    if (stack.length <= 1) return { ok: false, code: "NAVIGATION_STACK_LIMIT" };
    var started = performanceNow();
    var referrer = stack.length > 0 ? { route: stack[stack.length - 1].route } : null;
    var depth = Math.min(count, stack.length - 1);
    var target = stack[stack.length - 1 - depth];
    var event = routeFromHost(
      null,
      target ? target.route : "",
      target ? target.options : {},
      "navigateBack"
    );
    if (typeof routeEventId === "string" && routeEventId.length > 0) event.routeEventId = routeEventId;
    // onBeforeAppRoute also precedes a back; wx.rewriteRoute refuses it
    // because a back has no target URL to replace.
    pendingRouteRewrite = { used: false, target: event };
    try {
      fireRouteListeners("beforeAppRoute", event);
    } finally {
      pendingRouteRewrite = null;
    }
    return withRouteEvent(event, function () {
      for (var step = 0; step < count && stack.length > 1; step += 1) {
        unload(stack.pop());
      }
      var top = stack[stack.length - 1];
      if (!top) return { ok: false, code: "NAVIGATION_STACK_LIMIT" };
      if (typeof pageOptions(top).onShow === "function") pageOptions(top).onShow.call(top);
      post("page.show", { pageId: top.pageId, route: top.route, data: clone(top.data) });
      event.path = "/" + normalizeRoute(top.route);
      event.query = clone(top.options || {});
      completeRouteEvent(event);
      recordRoutePerformance(started, referrer, top.route, "navigateBack");
      return { ok: true, pageId: top.pageId };
    });
  };

  globalThis.__qchatClosePage = function (pageId) {
    var index = findPage(pageId);
    if (index === -1) return { ok: false, code: "BRIDGE_PAGE_CLOSED" };
    unload(stack.splice(index, 1)[0]);
    return { ok: true };
  };

  globalThis.__qchatDeliver = function (json) {
    var message = JSON.parse(String(json));
    var page = stack[stack.length - 1];
    if (!page) return { ok: false, code: "BRIDGE_PAGE_CLOSED" };
    var options = pageOptions(page);
    var handler = message && message.handler;
    if (typeof handler !== "string" || typeof options[handler] !== "function") return { ok: false, code: "BRIDGE_UNKNOWN_METHOD" };
    options[handler].call(page, normalizeEvent(message.event || message));
    return { ok: true };
  };

  // Page lifecycle events from the view receive the argument object itself,
  // not the DOM event wrapper that tap handlers receive. Keeping this separate
  // from __qchatDeliver means a tap and onPageScroll can never share a shape.
  globalThis.__qchatPageLifecycle = function (handler, arg) {
    if (handler === "onResize" && arg && arg.size) {
      refreshMediaQueries(arg.size.windowWidth, arg.size.windowHeight);
    }
    if (["onPageScroll", "onReachBottom", "onResize", "onTabItemTap", "onPullDownRefresh"].indexOf(handler) === -1) {
      return { ok: false, code: "BRIDGE_UNKNOWN_METHOD" };
    }
    var page = stack[stack.length - 1];
    if (!page) return { ok: false, code: "BRIDGE_PAGE_CLOSED" };
    var callback = pageOptions(page)[handler];
    if (typeof callback !== "function") return { ok: false, code: "BRIDGE_UNKNOWN_METHOD" };
    // WeChat calls onPullDownRefresh with no argument; the other view
    // lifecycles receive the argument object itself.
    if (handler === "onPullDownRefresh") callback.call(page);
    else callback.call(page, clone(arg === undefined || arg === null ? {} : arg));
    return { ok: true };
  };

  globalThis.__qchatAppLaunch = function (options) {
    var value = options && typeof options === "object" ? options : {};
    launchOptions = {
      path: typeof value.path === "string" ? value.path : "",
      query: value.query && typeof value.query === "object" ? clone(value.query) : {},
      scene: typeof value.scene === "number" ? value.scene : 1001
    };
    var exitState = value.exitState;
    if (exitState && typeof exitState === "object" &&
      typeof exitState.route === "string" && exitState.data !== undefined) {
      launchExitState = { route: exitState.route, data: clone(exitState.data) };
    } else {
      launchExitState = null;
    }
    if (app && typeof app.onLaunch === "function") app.onLaunch.call(app, value);
    if (app && typeof app.onShow === "function") app.onShow.call(app, value);
    callAppListeners("show", [value]);
    launchCompletedAt = performanceNow();
    return { ok: true };
  };
  // WeChat calls onSaveExitState right before the Mini Program may be
  // destroyed, so the page can hand back { data, expireTimeStamp }. The next
  // cold start exposes that data as this.exitState on the page it restores.
  // Expiry defaults to one day, and only the latest result is kept.
  globalThis.__qchatSaveExitState = function () {
    var page = stack[stack.length - 1];
    if (!page) return { ok: false, code: "BRIDGE_PAGE_CLOSED" };
    var callback = pageOptions(page).onSaveExitState;
    if (typeof callback !== "function") {
      return { ok: true, pageId: page.pageId, route: page.route, state: null };
    }
    var result = callback.call(page);
    if (result === undefined || result === null) {
      return { ok: true, pageId: page.pageId, route: page.route, state: null };
    }
    if (typeof result !== "object" || Array.isArray(result)) {
      return {
        ok: false,
        code: "API_INVALID_ARGUMENT",
        message: "onSaveExitState must return { data, expireTimeStamp }."
      };
    }
    var data = result.data;
    if (data === undefined) {
      return { ok: true, pageId: page.pageId, route: page.route, state: null };
    }
    var stored;
    try {
      stored = clone(data);
    } catch (error) {
      return {
        ok: false,
        code: "API_INVALID_ARGUMENT",
        message: "onSaveExitState data must be JSON-compatible."
      };
    }
    var expire = result.expireTimeStamp;
    if (expire === undefined || expire === null) expire = Date.now() + 24 * 60 * 60 * 1000;
    if (typeof expire !== "number" || !isFinite(expire)) {
      return {
        ok: false,
        code: "API_INVALID_ARGUMENT",
        message: "onSaveExitState expireTimeStamp must be a number."
      };
    }
    return {
      ok: true,
      pageId: page.pageId,
      route: page.route,
      state: { data: stored, expireTimeStamp: expire }
    };
  };
  globalThis.__qchatAppHide = function () {
    if (app && typeof app.onHide === "function") app.onHide.call(app);
    callAppListeners("hide", []);
    return { ok: true };
  };

  function callAppListeners(name, args) {
    var list = appListeners[name].slice();
    for (var index = 0; index < list.length; index += 1) {
      try { list[index].apply(null, args); } catch (error) { /* listener */ }
    }
  }
  function appListener(name) {
    return function (callback) {
      if (typeof callback === "function" && appListeners[name].indexOf(callback) === -1) appListeners[name].push(callback);
    };
  }
  function removeAppListener(name) {
    return function (callback) {
      var list = appListeners[name];
      if (callback === undefined) {
        list.length = 0;
        return;
      }
      var index = list.indexOf(callback);
      if (index !== -1) list.splice(index, 1);
    };
  }
  globalThis.__qchatClearTimers = function () {
    timers.forEach(function (id) { nativeClearTimeout(id); nativeClearInterval(id); });
    timers.clear();
    frames = Object.create(null);
    return { ok: true };
  };

  // Theme listeners are plain JS functions, so they stay inside the engine.
  // The host pushes the resolved theme with __qchatTheme; a fixed-theme page
  // never receives a push (ADR 006), so no filtering is needed here.
  var themeListeners = [];
  globalThis.__qchatTheme = function (theme) {
    var value = String(theme);
    if (value !== "light" && value !== "dark") return { ok: false, code: "THEME_INVALID_VALUE" };
    var current = themeListeners.slice();
    for (var index = 0; index < current.length; index += 1) {
      try {
        current[index]({ theme: value });
      } catch (error) {
        // A listener must not stop the others or the host call.
      }
    }
    return { ok: true };
  };

  // The host reports a failed lazy load of a subpackage. QChat installs every
  // subpackage in the same bundle, so the hook is the delivery point a future
  // lazy loader can call; it never invents an event on its own.
  globalThis.__qchatLazyLoadError = function (json) {
    var detail = {};
    try { detail = JSON.parse(String(json === undefined ? "{}" : json)); } catch (error) { detail = {}; }
    if (!detail || typeof detail !== "object") detail = {};
    var current = appListeners.lazyLoadError.slice();
    for (var index = 0; index < current.length; index += 1) {
      try { current[index](detail); } catch (error) { /* a listener cannot stop the rest */ }
    }
    return { ok: true };
  };

  // The host owns the audio focus observation (Android/iOS) and reports the two
  // WeChat interruption events without arguments.
  globalThis.__qchatAudioInterruption = function (begin) {
    callAppListeners(begin === true ? "audioInterruptionBegin" : "audioInterruptionEnd", []);
    return { ok: true };
  };

  // The host owns the multicast socket and the DNS-SD resolver. It reports every
  // found, lost, resolve-failure and stop event here; the page listeners see the
  // documented payloads, never a synthesized address.
  globalThis.__qchatLocalService = function (event, json) {
    var detail = {};
    try { detail = JSON.parse(String(json === undefined ? "{}" : json)); } catch (error) { detail = {}; }
    if (!detail || typeof detail !== "object") detail = {};
    var name;
    var payload;
    if (event === "found") {
      name = "localServiceFound";
      payload = {
        serviceType: String(detail.serviceType || ""),
        serviceName: String(detail.serviceName || ""),
        ip: String(detail.ip || ""),
        port: Number(detail.port) || 0
      };
    } else if (event === "lost" || event === "resolveFail") {
      name = event === "lost" ? "localServiceLost" : "localServiceResolveFail";
      payload = {
        serviceType: String(detail.serviceType || ""),
        serviceName: String(detail.serviceName || "")
      };
    } else if (event === "stop") {
      name = "localServiceDiscoveryStop";
      payload = {};
    } else {
      return { ok: false, code: "BRIDGE_INVALID_MESSAGE" };
    }
    callAppListeners(name, [payload]);
    return { ok: true };
  };

  globalThis.setTimeout = function (handler, ms) {
    var id = nativeSetTimeout(handler, Math.min(Number(ms) || 0, 60000));
    timers.add(id);
    return id;
  };
  globalThis.clearTimeout = function (id) { timers.delete(id); nativeClearTimeout(id); };
  globalThis.setInterval = function (handler, ms) {
    var id = nativeSetInterval(handler, Math.max(1, Math.min(Number(ms) || 0, 60000)));
    timers.add(id);
    return id;
  };
  globalThis.clearInterval = function (id) { timers.delete(id); nativeClearInterval(id); };

  // requestAnimationFrame is a 16 ms tracked timer: it is cleared with the
  // session timers, and cancelAnimationFrame removes the same handle.
  var frameSeq = 0;
  var frames = Object.create(null);
  globalThis.requestAnimationFrame = function (callback) {
    if (typeof callback !== "function") {
      throw { code: "API_INVALID_ARGUMENT", message: "requestAnimationFrame needs a callback." };
    }
    frameSeq += 1;
    var frameId = frameSeq;
    var handle = nativeSetTimeout(function () {
      delete frames[frameId];
      timers.delete(handle);
      callback(Date.now());
    }, 16);
    frames[frameId] = handle;
    timers.add(handle);
    return frameId;
  };
  globalThis.cancelAnimationFrame = function (frameId) {
    var handle = frames[Number(frameId)];
    if (handle === undefined) return;
    delete frames[Number(frameId)];
    timers.delete(handle);
    nativeClearTimeout(handle);
  };

  // requestIdleCallback cannot observe a browser idle period: the Service
  // Runtime is a script context, not a page. It runs as a 1 ms tracked timer
  // and hands the callback a deadline with a small budget, which is the same
  // approximation WeChat makes on a busy phone. A timeout that has already
  // elapsed sets didTimeout and leaves no time remaining.
  var IDLE_BUDGET_MS = 50;
  var idleSeq = 0;
  var idleCallbacks = Object.create(null);
  var wxIdle = function (callback, options) {
    if (typeof callback !== "function") {
      throw { code: "API_INVALID_ARGUMENT", message: "requestIdleCallback needs a callback." };
    }
    var timeout = options && typeof options.timeout === "number" && isFinite(options.timeout)
      ? Math.max(0, options.timeout)
      : 0;
    var started = Date.now();
    idleSeq += 1;
    var idleId = idleSeq;
    var handle = nativeSetTimeout(function () {
      delete idleCallbacks[idleId];
      timers.delete(handle);
      var now = Date.now();
      var didTimeout = timeout > 0 && now - started >= timeout;
      var deadline = didTimeout ? now : now + IDLE_BUDGET_MS;
      callback({
        didTimeout: didTimeout,
        timeRemaining: function () {
          var left = deadline - Date.now();
          return left > 0 ? left : 0;
        }
      });
    }, 1);
    idleCallbacks[idleId] = handle;
    timers.add(handle);
    return idleId;
  };
  var wxCancelIdle = function (idleId) {
    var handle = idleCallbacks[Number(idleId)];
    if (handle === undefined) return;
    delete idleCallbacks[Number(idleId)];
    timers.delete(handle);
    nativeClearTimeout(handle);
  };

  // ---------------------------------------------------------------- wx.* ----
  function syncCall(method, params) {
    if (typeof host.sync !== "function") {
      throw { code: "API_UNSUPPORTED", message: "This engine adapter has no synchronous host channel." };
    }
    var raw = host.sync(method, JSON.stringify(params || {}));
    var response = JSON.parse(String(raw));
    if (response && response.ok) return response.result;
    throw (response && response.error) || { code: "API_FAILED", message: "The API call failed." };
  }

  // A caller that ignores the returned Promise must not leave an unhandled
  // rejection when the page closes with a call in flight. The original Promise
  // still rejects for a caller that attached a handler; this only marks it as
  // observed, which is also what WeChat does (it reports through
  // App.onUnhandledRejection instead of aborting the service).
  function observe(promise) {
    promise.then(undefined, function () {});
    return promise;
  }

  function asyncCall(method, params, options) {
    var opts = options && typeof options === "object" ? options : {};
    var promise = observe(globalThis.__qchatCall(method, params || {}));
    if (typeof opts.success === "function" || typeof opts.fail === "function" || typeof opts.complete === "function") {
      promise.then(function (result) {
        if (typeof opts.success === "function") opts.success(result);
        if (typeof opts.complete === "function") opts.complete(result);
      }, function (error) {
        if (typeof opts.fail === "function") opts.fail(error);
        if (typeof opts.complete === "function") opts.complete(error);
      });
    }
    return promise;
  }

  // Reject a call locally, without a bridge round trip. Used when there is no
  // open socket for the legacy global socket APIs.
  function rejectCall(code, message, options) {
    var opts = options && typeof options === "object" ? options : {};
    var promise = observe(Promise.reject({ code: code, message: message }));
    if (typeof opts.fail === "function" || typeof opts.complete === "function") {
      promise.then(function (result) {
        if (typeof opts.complete === "function") opts.complete(result);
      }, function (error) {
        if (typeof opts.fail === "function") opts.fail(error);
        if (typeof opts.complete === "function") opts.complete(error);
      });
    }
    return promise;
  }

  // Some WeChat APIs have a synchronous twin but are still documented with a
  // callback/Promise form. Reading the sync value and delivering it in a
  // microtask behaves the same for page code and keeps working on the device
  // engine, where the asynchronous bridge does not implement these calls.
  function asyncFromSync(syncMethod, params, options) {
    var opts = options && typeof options === "object" ? options : {};
    return observe(new Promise(function (resolve, reject) {
      microtask(function () {
        try {
          var value = syncCall(syncMethod, params || {});
          if (typeof opts.success === "function") opts.success(value);
          if (typeof opts.complete === "function") opts.complete(value);
          resolve(value);
        } catch (error) {
          if (typeof opts.fail === "function") opts.fail(error);
          if (typeof opts.complete === "function") opts.complete(error);
          reject(error);
        }
      });
    }));
  }

  function requiredString(options, name) {
    if (!options || typeof options[name] !== "string" || options[name].length === 0) {
      throw { code: "API_INVALID_ARGUMENT", message: name + " must be a non-empty string." };
    }
    return options[name];
  }

  function requiredNumber(options, name) {
    if (!options || typeof options[name] !== "number" || !isFinite(options[name])) {
      throw { code: "API_INVALID_ARGUMENT", message: name + " must be a number." };
    }
    return options[name];
  }

  function storageKey(options) {
    return requiredString(options, "key");
  }

  function pickRequest(options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = { url: requiredString(opts, "url") };
    if (opts.method !== undefined) params.method = opts.method;
    if (opts.data !== undefined) params.data = clone(opts.data);
    if (opts.header !== undefined) params.header = clone(opts.header);
    if (opts.timeout !== undefined) params.timeout = opts.timeout;
    if (opts.responseType !== undefined) params.responseType = opts.responseType;
    if (opts.dataType !== undefined) params.dataType = opts.dataType;
    if (opts.enableChunked !== undefined) params.enableChunked = opts.enableChunked;
    return params;
  }

  // ----------------------------------------------------- cache manager ----
  // wx.createCacheManager is a page-facing object whose methods answer
  // synchronously, so the rules and the cache table live in the engine, like
  // WeChat's. Only the network call the manager wraps crosses the bridge.
  var cacheManager = null;
  var CACHE_DEFAULT_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
  var CACHE_MAX_AGE_LIMIT = 30 * 24 * 60 * 60 * 1000;
  var CACHE_EVENTS = ["request", "enterWeakNetwork", "exitWeakNetwork"];
  var CACHE_API_LIST = ["wx.login", "wx.checkSession", "wx.getSetting"];
  var CACHE_METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS", "HEAD"];

  function isRegExp(value) {
    return Object.prototype.toString.call(value) === "[object RegExp]";
  }

  function cacheMaxAge(value, fallback) {
    var age = typeof value === "number" && isFinite(value) && value > 0 ? value : fallback;
    return age > CACHE_MAX_AGE_LIMIT ? CACHE_MAX_AGE_LIMIT : age;
  }

  function splitUrl(text) {
    var raw = String(text === undefined || text === null ? "" : text);
    var hash = raw.indexOf("#");
    if (hash !== -1) raw = raw.slice(0, hash);
    var match = /^([A-Za-z][A-Za-z0-9+.-]*:)\/\/([^\/?#]*)([^?#]*)(\?[^#]*)?$/.exec(raw);
    var origin = "";
    var path = raw;
    var queryText = "";
    if (match) {
      origin = match[1] + "//" + match[2];
      path = match[3] || "/";
      queryText = match[4] || "";
    } else {
      var mark = raw.indexOf("?");
      if (mark !== -1) {
        path = raw.slice(0, mark);
        queryText = raw.slice(mark);
      }
    }
    if (path === "") path = "/";
    if (path.charAt(0) !== "/") path = "/" + path;
    if (path.length > 1 && path.charAt(path.length - 1) === "/") {
      path = path.slice(0, path.length - 1);
    }
    var query = [];
    var body = queryText.charAt(0) === "?" ? queryText.slice(1) : queryText;
    if (body.length > 0) {
      var parts = body.split("&");
      for (var index = 0; index < parts.length; index += 1) {
        if (parts[index] === "") continue;
        var eq = parts[index].indexOf("=");
        var name = eq === -1 ? parts[index] : parts[index].slice(0, eq);
        var value = eq === -1 ? "" : parts[index].slice(eq + 1);
        try { name = decodeURIComponent(name); } catch (error) { /* keep raw */ }
        try { value = decodeURIComponent(value); } catch (error) { /* keep raw */ }
        query.push({ name: name, value: value, hasValue: eq !== -1 });
      }
    }
    return { origin: origin, path: path, query: query };
  }

  function queryValue(parts, name) {
    for (var index = 0; index < parts.length; index += 1) {
      if (parts[index].name === name) return parts[index].value;
    }
    return undefined;
  }

  function cacheQueryString(parts) {
    var out = [];
    for (var index = 0; index < parts.length; index += 1) {
      out.push(parts[index].name + "=" + parts[index].value);
    }
    return out.length > 0 ? "?" + out.join("&") : "";
  }

  function cacheOrigin(cm, split) {
    if (split.origin) return split.origin;
    if (!cm.origin) return "";
    return splitUrl(cm.origin).origin;
  }

  function cacheUrlParts(cm, url) {
    var split = splitUrl(url);
    split.origin = cacheOrigin(cm, split);
    return split;
  }

  function cacheSegments(path) {
    var raw = path.split("/");
    var out = [];
    for (var index = 0; index < raw.length; index += 1) {
      if (raw[index] !== "") out.push(raw[index]);
    }
    return out;
  }

  function cachePathMatches(rulePath, requestPath) {
    var rule = cacheSegments(rulePath);
    var request = cacheSegments(requestPath);
    if (rule.length !== request.length) return false;
    for (var index = 0; index < rule.length; index += 1) {
      var part = rule[index];
      if (part.charAt(0) === ":") {
        if (part.length === 1) return false;
      } else if (part !== request[index]) {
        return false;
      }
    }
    return true;
  }

  function cacheTypeMatches(type, value) {
    if (type === "any") return true;
    if (type === "null") return value === null;
    if (type.length > 2 && type.slice(type.length - 2) === "[]") {
      if (!Array.isArray(value)) return false;
      var base = type.slice(0, type.length - 2);
      for (var index = 0; index < value.length; index += 1) {
        if (!cacheTypeMatches(base, value[index])) return false;
      }
      return true;
    }
    if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
    return typeof value === type;
  }

  function cacheSchemaMatches(schema, value) {
    if (!schema || typeof schema !== "object") return true;
    if (schema.type !== undefined && !cacheTypeMatches(String(schema.type), value)) return false;
    if (schema.value === undefined) return true;
    if (typeof schema.value === "function") return !!schema.value(value);
    if (isRegExp(schema.value)) {
      schema.value.lastIndex = 0;
      return schema.value.test(String(value));
    }
    if (Array.isArray(schema.value)) {
      if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
      return cacheDataMatches(schema.value, value);
    }
    return String(value) === String(schema.value);
  }

  function cacheDataMatches(rules, data) {
    var value = data;
    if (typeof value === "string") {
      try { value = JSON.parse(value); } catch (error) { return false; }
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    for (var index = 0; index < rules.length; index += 1) {
      var rule = rules[index];
      if (!rule || typeof rule !== "object" || typeof rule.name !== "string") return false;
      var schemas = Array.isArray(rule.schema) ? rule.schema : [rule.schema];
      var matched = false;
      for (var inner = 0; inner < schemas.length; inner += 1) {
        if (cacheSchemaMatches(schemas[inner], value[rule.name])) {
          matched = true;
          break;
        }
      }
      if (!matched) return false;
    }
    return true;
  }

  function cacheRuleId(cm) {
    cm.ruleSeq += 1;
    return "cache-rule-" + cm.ruleSeq;
  }

  function parseCacheRule(cm, rule) {
    var parsed = {
      id: "",
      method: "",
      origin: "",
      path: "/",
      query: [],
      regex: null,
      dataSchema: [],
      maxAge: cm.maxAge
    };
    var url = "";
    if (typeof rule === "string") {
      url = rule.trim();
      if (url.length === 0) throw { code: "API_INVALID_ARGUMENT", message: "rule must not be empty." };
      var methodMatch = /^([A-Za-z]+)\s+(.+)$/.exec(url);
      if (methodMatch && CACHE_METHODS.indexOf(methodMatch[1].toUpperCase()) !== -1) {
        parsed.method = methodMatch[1].toUpperCase();
        url = methodMatch[2];
      }
    } else if (isRegExp(rule)) {
      parsed.regex = rule;
    } else if (rule && typeof rule === "object") {
      if (rule.id !== undefined) {
        if (typeof rule.id !== "string" || rule.id.length === 0) {
          throw { code: "API_INVALID_ARGUMENT", message: "rule.id must be a non-empty string." };
        }
        parsed.id = rule.id;
      }
      if (rule.method !== undefined) {
        if (typeof rule.method !== "string" || CACHE_METHODS.indexOf(rule.method.toUpperCase()) === -1) {
          throw { code: "API_INVALID_ARGUMENT", message: "rule.method is invalid." };
        }
        parsed.method = rule.method.toUpperCase();
      }
      if (rule.maxAge !== undefined) parsed.maxAge = cacheMaxAge(rule.maxAge, cm.maxAge);
      if (isRegExp(rule.url)) parsed.regex = rule.url;
      else if (typeof rule.url === "string" && rule.url.length > 0) url = rule.url;
      else throw { code: "API_INVALID_ARGUMENT", message: "rule.url is required." };
      if (rule.dataSchema !== undefined) {
        if (!Array.isArray(rule.dataSchema)) {
          throw { code: "API_INVALID_ARGUMENT", message: "rule.dataSchema must be an array." };
        }
        parsed.dataSchema = rule.dataSchema;
      }
    } else {
      throw { code: "API_INVALID_ARGUMENT", message: "rule must be a string, RegExp or object." };
    }
    if (url) {
      var split = splitUrl(url);
      parsed.path = split.path;
      parsed.query = split.query;
      if (split.origin) parsed.origin = split.origin;
      else if (cm.origin) parsed.origin = splitUrl(cm.origin).origin;
    }
    if (!parsed.id) parsed.id = cacheRuleId(cm);
    return parsed;
  }

  function cacheRuleMatches(cm, rule, method, split, data) {
    if (rule.method && rule.method !== method) return false;
    if (rule.regex) {
      var source = String(rule.regex.source || "");
      var target;
      if (source.indexOf("://") !== -1) {
        target = split.origin + split.path + cacheQueryString(split.query);
      } else {
        if (cm.origin && split.origin && split.origin !== splitUrl(cm.origin).origin) return false;
        target = split.path + cacheQueryString(split.query);
      }
      rule.regex.lastIndex = 0;
      if (!rule.regex.test(target)) return false;
    } else {
      if (rule.origin && rule.origin !== split.origin) return false;
      if (!cachePathMatches(rule.path, split.path)) return false;
      for (var index = 0; index < rule.query.length; index += 1) {
        var declared = rule.query[index];
        var actual = queryValue(split.query, declared.name);
        if (actual === undefined) return false;
        if (declared.hasValue && actual !== declared.value) return false;
      }
    }
    if (rule.dataSchema.length > 0 && !cacheDataMatches(rule.dataSchema, data)) return false;
    return true;
  }

  function cacheCanonical(value) {
    if (value === undefined) return "";
    if (value === null) return "null";
    if (typeof value === "object") {
      try { return JSON.stringify(value); } catch (error) { return String(value); }
    }
    return String(value);
  }

  function cacheIdFor(rule, method, split, data) {
    var text = method + " " + split.origin + split.path;
    if (rule.query.length > 0) {
      var query = [];
      for (var index = 0; index < rule.query.length; index += 1) {
        var name = rule.query[index].name;
        var value = queryValue(split.query, name);
        query.push(name + "=" + (value === undefined ? "" : value));
      }
      text += "?" + query.join("&");
    }
    if (rule.dataSchema.length > 0) {
      var parsed = data;
      if (typeof parsed === "string") {
        try { parsed = JSON.parse(parsed); } catch (error) { parsed = null; }
      }
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        var fields = [];
        for (var inner = 0; inner < rule.dataSchema.length; inner += 1) {
          var field = rule.dataSchema[inner];
          if (field && typeof field.name === "string") {
            fields.push(field.name + "=" + cacheCanonical(parsed[field.name]));
          }
        }
        if (fields.length > 0) text += "#" + fields.join("&");
      }
    }
    return text;
  }

  function cacheMark(value) {
    if (value !== null && typeof value === "object") {
      var copy = clone(value);
      copy.fromCache = true;
      return copy;
    }
    return value;
  }

  function cacheMatch(cm, evt) {
    if (!evt || typeof evt !== "object" || typeof evt.url !== "string") return null;
    var method = typeof evt.method === "string" && evt.method.length > 0 ? evt.method.toUpperCase() : "GET";
    var split = cacheUrlParts(cm, evt.url);
    for (var index = 0; index < cm.rules.length; index += 1) {
      var rule = cm.rules[index];
      if (!cacheRuleMatches(cm, rule, method, split, evt.data)) continue;
      var cacheId = cacheIdFor(rule, method, split, evt.data);
      var result = { ruleId: rule.id, cacheId: cacheId, maxAge: rule.maxAge };
      var entry = cm.caches[cacheId];
      if (entry) {
        if (Date.now() - entry.createTime <= entry.maxAge) {
          result.data = cacheMark(entry.data);
          result.createTime = entry.createTime;
        } else {
          delete cm.caches[cacheId];
        }
      }
      return result;
    }
    return null;
  }

  function cacheStore(cm, evt, result) {
    if (result === undefined || !evt || typeof evt.url !== "string") return;
    var method = typeof evt.method === "string" && evt.method.length > 0 ? evt.method.toUpperCase() : "GET";
    var split = cacheUrlParts(cm, evt.url);
    for (var index = 0; index < cm.rules.length; index += 1) {
      var rule = cm.rules[index];
      if (!cacheRuleMatches(cm, rule, method, split, evt.data)) continue;
      cm.caches[cacheIdFor(rule, method, split, evt.data)] = {
        data: clone(result),
        createTime: Date.now(),
        maxAge: rule.maxAge,
        ruleId: rule.id
      };
      return;
    }
  }

  function cacheAddRule(cm, rule) {
    var parsed = parseCacheRule(cm, rule);
    for (var index = 0; index < cm.rules.length; index += 1) {
      if (cm.rules[index].id === parsed.id) {
        cm.rules.splice(index, 1);
        break;
      }
    }
    cm.rules.push(parsed);
    return parsed.id;
  }

  function cacheDropRuleCaches(cm, id) {
    var ids = Object.keys(cm.caches);
    for (var index = 0; index < ids.length; index += 1) {
      if (cm.caches[ids[index]].ruleId === id) delete cm.caches[ids[index]];
    }
  }

  function cacheDeleteRule(cm, id) {
    if (typeof id !== "string") return;
    for (var index = 0; index < cm.rules.length; index += 1) {
      if (cm.rules[index].id === id) {
        cm.rules.splice(index, 1);
        break;
      }
    }
    cacheDropRuleCaches(cm, id);
  }

  function cacheOn(cm, event, handler) {
    if (CACHE_EVENTS.indexOf(event) === -1) {
      throw { code: "API_INVALID_ARGUMENT", message: "event must be request, enterWeakNetwork or exitWeakNetwork." };
    }
    if (typeof handler !== "function") {
      throw { code: "API_INVALID_ARGUMENT", message: "handler must be a function." };
    }
    var list = cm.listeners[event];
    if (list.indexOf(handler) === -1) list.push(handler);
  }

  function cacheOff(cm, event, handler) {
    var list = cm.listeners[event];
    if (!list) return;
    if (handler === undefined) {
      cm.listeners[event] = [];
      return;
    }
    var index = list.indexOf(handler);
    if (index !== -1) list.splice(index, 1);
  }

  function cacheEmit(cm, event, payload) {
    var list = cm.listeners[event];
    for (var index = 0; index < list.length; index += 1) {
      try { list[index](payload || {}); } catch (error) { /* one listener cannot stop the rest */ }
    }
  }

  function cacheServing(cm) {
    if (cm.mode === "always") return true;
    if (cm.mode === "none") return cm.state === 1;
    return cm.weak;
  }

  function cacheActive(cm) {
    return cm.mode !== "none" || cm.state === 1;
  }

  function cacheUpdateState(cm) {
    var next = cm.mode === "always" ? 1 : cm.mode === "weakNetwork" ? (cm.weak ? 1 : 0) : cm.state;
    cm.state = next;
    if (cm.manager) cm.manager.state = next;
    if (cm.weak !== cm.lastWeak) {
      cm.lastWeak = cm.weak;
      cacheEmit(cm, cm.weak ? "enterWeakNetwork" : "exitWeakNetwork");
    }
  }

  function cacheTrackNetwork(cm) {
    cm.networkReady = observe(globalThis.__qchatCall("wx.getNetworkType", {})).then(
      function (result) {
        var type = result && typeof result.networkType === "string" ? result.networkType : "unknown";
        cm.networkType = type;
        cm.weak = type === "none" || type === "2g" || type === "3g";
        cacheUpdateState(cm);
        return type;
      },
      function () {
        // A device host without connectivity information stays online; the
        // request still works and always/none keep their documented state.
        cm.networkType = "unknown";
        cm.weak = false;
        cacheUpdateState(cm);
        return "unknown";
      }
    );
  }

  function cacheApiCall(cm, name, original, options) {
    var opts = options && typeof options === "object" ? options : {};
    if (!cacheActive(cm)) return original(opts);
    var entry = cm.apiCaches[name];
    if (entry && Date.now() - entry.createTime <= entry.maxAge) {
      return cacheAsyncResult(opts, cacheMark(entry.data));
    }
    if (entry) delete cm.apiCaches[name];
    var wrapped = {};
    for (var key in opts) {
      if (Object.prototype.hasOwnProperty.call(opts, key)) wrapped[key] = opts[key];
    }
    var success = opts.success;
    wrapped.success = function (result) {
      cm.apiCaches[name] = { data: clone(result), createTime: Date.now(), maxAge: cm.maxAge };
      if (typeof success === "function") success(result);
    };
    return original(wrapped);
  }

  function cacheAsyncResult(options, value) {
    var opts = options && typeof options === "object" ? options : {};
    var promise = observe(Promise.resolve(value));
    if (typeof opts.success === "function" || typeof opts.fail === "function" || typeof opts.complete === "function") {
      promise.then(function (result) {
        if (typeof opts.success === "function") opts.success(result);
        if (typeof opts.complete === "function") opts.complete(result);
      }, function (error) {
        if (typeof opts.fail === "function") opts.fail(error);
        if (typeof opts.complete === "function") opts.complete(error);
      });
    }
    return promise;
  }

  function installCacheApiCalls(cm) {
    for (var index = 0; index < cm.apiList.length; index += 1) {
      (function (name) {
        var key = name.indexOf("wx.") === 0 ? name.slice(3) : name;
        var original = wx[key];
        if (typeof original !== "function") return;
        wx[key] = function (options) {
          return cacheApiCall(cm, name, original, options);
        };
      })(cm.apiList[index]);
    }
  }

  function cacheCreateTask() {
    var handlers = taskHandlers();
    var task = { taskId: "" };
    var taskId = registerTask("r", task, handlers);
    task.taskId = taskId;
    task.onProgressUpdate = function (callback) { taskAddListener(handlers, "progress", callback); };
    task.offProgressUpdate = function (callback) { taskRemoveListener(handlers, "progress", callback); };
    installTaskListeners(task, handlers, ["headersReceived", "chunkReceived"]);
    var handle = {
      task: task,
      taskId: taskId,
      aborted: false,
      networkPromise: null,
      abortReject: null,
      abortPromise: null
    };
    handle.abortPromise = new Promise(function (resolve, reject) {
      handle.abortReject = reject;
    });
    task.abort = function (abortOptions) {
      handle.aborted = true;
      var running = handle.networkPromise !== null;
      delete tasks[taskId];
      if (handle.abortReject) {
        handle.abortReject({ code: "API_CANCELLED", message: "request:fail abort" });
        handle.abortReject = null;
      }
      // A request served from cache never reached the host, so there is no
      // task to cancel.
      if (running) asyncCall("qchat.task", { taskId: taskId, op: "abort" }, abortOptions);
    };
    return handle;
  }

  function cacheNetworkRequest(cm, handle, params, evt, requestOptions) {
    if (handle.aborted) {
      return observe(Promise.reject({ code: "API_CANCELLED", message: "request:fail abort" }));
    }
    var options = requestOptions && typeof requestOptions === "object" ? requestOptions : {};
    params.taskId = handle.taskId;
    var promise = observe(globalThis.__qchatCall("wx.request", params)).then(
      function (result) {
        delete tasks[handle.taskId];
        if (options.needUpdateCache === true) cacheStore(cm, evt, result);
        return result;
      },
      function (error) {
        delete tasks[handle.taskId];
        throw error;
      }
    );
    handle.networkPromise = promise;
    return promise;
  }

  function cacheFireRequest(cm, evt) {
    var list = cm.listeners.request;
    if (list.length === 0) return null;
    var promise = null;
    for (var index = 0; index < list.length; index += 1) {
      try {
        var value = list[index](evt);
        if (promise === null && value && typeof value.then === "function") promise = value;
      } catch (error) {
        if (promise === null) promise = Promise.reject(error);
      }
    }
    return promise;
  }

  function cacheRequest(cm, options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = pickRequest(opts);
    var method = typeof opts.method === "string" && opts.method.length > 0 ? opts.method.toUpperCase() : "GET";
    var handle = cacheCreateTask();
    var evt = {
      url: params.url,
      data: opts.data === undefined ? undefined : clone(opts.data),
      method: method,
      request: function (requestOptions) {
        return cacheNetworkRequest(cm, handle, params, evt, requestOptions);
      }
    };
    function work() {
      if (handle.aborted) {
        return Promise.reject({ code: "API_CANCELLED", message: "request:fail abort" });
      }
      if (!cacheServing(cm)) {
        if (handle.networkPromise) return handle.networkPromise;
        return cacheNetworkRequest(cm, handle, params, evt, null).then(function (result) {
          cacheStore(cm, evt, result);
          return result;
        });
      }
      var handlerPromise = cacheFireRequest(cm, evt);
      if (handlerPromise) return handlerPromise;
      if (handle.networkPromise) return handle.networkPromise;
      var match = cacheMatch(cm, evt);
      if (match && match.data !== undefined) return Promise.resolve(match.data);
      return cacheNetworkRequest(cm, handle, params, evt, null).then(function (result) {
        cacheStore(cm, evt, result);
        return result;
      });
    }
    // In weak-network mode the answer depends on the current connection; wait
    // for the one host probe the manager issued at creation. always and none
    // do not depend on it.
    var ready = cm.mode === "weakNetwork" && cm.networkReady ? cm.networkReady : Promise.resolve();
    var settled = Promise.race([ready.then(work), handle.abortPromise]);
    settled.then(function () {
      delete tasks[handle.taskId];
    }, function () {
      delete tasks[handle.taskId];
    });
    cacheAsyncResult(opts, settled);
    return handle.task;
  }

  function createCacheManager(options) {
    if (cacheManager) return cacheManager.manager;
    var opts = options && typeof options === "object" ? options : {};
    var mode = opts.mode === "always" || opts.mode === "none" ? opts.mode : "weakNetwork";
    var cm = {
      mode: mode,
      origin: typeof opts.origin === "string" ? opts.origin.replace(/\/+$/, "") : "",
      maxAge: cacheMaxAge(opts.maxAge, CACHE_DEFAULT_MAX_AGE),
      state: mode === "always" ? 1 : 0,
      weak: false,
      lastWeak: false,
      networkType: "unknown",
      networkReady: null,
      rules: [],
      ruleSeq: 0,
      caches: Object.create(null),
      apiCaches: Object.create(null),
      listeners: { request: [], enterWeakNetwork: [], exitWeakNetwork: [] },
      apiList: CACHE_API_LIST.slice()
    };
    if (opts.extra && typeof opts.extra === "object" && Array.isArray(opts.extra.apiList)) {
      var selected = [];
      for (var index = 0; index < opts.extra.apiList.length; index += 1) {
        var name = opts.extra.apiList[index];
        if (typeof name === "string" && CACHE_API_LIST.indexOf(name) !== -1 && selected.indexOf(name) === -1) {
          selected.push(name);
        }
      }
      cm.apiList = selected;
    }
    var manager = {
      mode: cm.mode,
      origin: cm.origin,
      maxAge: cm.maxAge,
      state: cm.state
    };
    manager.addRule = function (rule) {
      return cacheAddRule(cm, rule);
    };
    manager.addRules = function (rules) {
      if (!Array.isArray(rules)) throw { code: "API_INVALID_ARGUMENT", message: "rules must be an array." };
      var ids = [];
      for (var index = 0; index < rules.length; index += 1) ids.push(cacheAddRule(cm, rules[index]));
      return ids;
    };
    manager.deleteRule = function (id) {
      cacheDeleteRule(cm, id);
    };
    manager.deleteRules = function (ids) {
      if (!Array.isArray(ids)) return;
      for (var index = 0; index < ids.length; index += 1) cacheDeleteRule(cm, ids[index]);
    };
    manager.clearRules = function () {
      cm.rules = [];
      cm.caches = Object.create(null);
    };
    manager.on = function (event, handler) {
      cacheOn(cm, event, handler);
    };
    manager.off = function (event, handler) {
      cacheOff(cm, event, handler);
    };
    manager.start = function () {
      if (cm.mode !== "none") return;
      cm.state = 1;
      manager.state = 1;
    };
    manager.stop = function () {
      if (cm.mode !== "none") return;
      cm.state = 0;
      manager.state = 0;
    };
    manager.match = function (evt) {
      return cacheMatch(cm, evt);
    };
    manager.deleteCache = function (id) {
      if (typeof id === "string") delete cm.caches[id];
    };
    manager.deleteCaches = function (ids) {
      if (!Array.isArray(ids)) return;
      for (var index = 0; index < ids.length; index += 1) {
        if (typeof ids[index] === "string") delete cm.caches[ids[index]];
      }
    };
    manager.clearCaches = function () {
      cm.caches = Object.create(null);
      cm.apiCaches = Object.create(null);
    };
    cm.manager = manager;
    cacheManager = { cm: cm, manager: manager };
    cacheTrackNetwork(cm);
    installCacheApiCalls(cm);
    return manager;
  }

  var wx = {};
  wx.requestIdleCallback = wxIdle;
  wx.cancelIdleCallback = wxCancelIdle;
  wx.onError = appListener("error");
  wx.offError = removeAppListener("error");
  wx.onUnhandledRejection = appListener("unhandled");
  wx.offUnhandledRejection = removeAppListener("unhandled");
  wx.onPageNotFound = appListener("notFound");
  wx.offPageNotFound = removeAppListener("notFound");
  wx.onAppShow = appListener("show");
  wx.offAppShow = removeAppListener("show");
  wx.onAppHide = appListener("hide");
  wx.offAppHide = removeAppListener("hide");
  wx.onLazyLoadError = appListener("lazyLoadError");
  wx.offLazyLoadError = removeAppListener("lazyLoadError");
  wx.onAudioInterruptionBegin = appListener("audioInterruptionBegin");
  wx.offAudioInterruptionBegin = removeAppListener("audioInterruptionBegin");
  wx.onAudioInterruptionEnd = appListener("audioInterruptionEnd");
  wx.offAudioInterruptionEnd = removeAppListener("audioInterruptionEnd");
  wx.onLocalServiceFound = appListener("localServiceFound");
  wx.offLocalServiceFound = removeAppListener("localServiceFound");
  wx.onLocalServiceLost = appListener("localServiceLost");
  wx.offLocalServiceLost = removeAppListener("localServiceLost");
  wx.onLocalServiceResolveFail = appListener("localServiceResolveFail");
  wx.offLocalServiceResolveFail = removeAppListener("localServiceResolveFail");
  wx.onLocalServiceDiscoveryStop = appListener("localServiceDiscoveryStop");
  wx.offLocalServiceDiscoveryStop = removeAppListener("localServiceDiscoveryStop");

  function routeListener(name) {
    return function (callback) {
      if (typeof callback === "function" && routeListeners[name].indexOf(callback) === -1) routeListeners[name].push(callback);
    };
  }
  function removeRouteListener(name) {
    return function (callback) {
      var list = routeListeners[name];
      if (callback === undefined) {
        list.length = 0;
        return;
      }
      var index = list.indexOf(callback);
      if (index !== -1) list.splice(index, 1);
    };
  }
  wx.onBeforeAppRoute = routeListener("beforeAppRoute");
  wx.offBeforeAppRoute = removeRouteListener("beforeAppRoute");
  wx.onAppRoute = routeListener("appRoute");
  wx.offAppRoute = removeRouteListener("appRoute");
  wx.onAppRouteDone = routeListener("appRouteDone");
  wx.offAppRouteDone = removeRouteListener("appRouteDone");
  wx.onBeforePageLoad = routeListener("beforePageLoad");
  wx.offBeforePageLoad = removeRouteListener("beforePageLoad");
  wx.onAfterPageLoad = routeListener("afterPageLoad");
  wx.offAfterPageLoad = removeRouteListener("afterPageLoad");
  wx.onBeforePageUnload = routeListener("beforePageUnload");
  wx.offBeforePageUnload = removeRouteListener("beforePageUnload");
  wx.onAfterPageUnload = routeListener("afterPageUnload");
  wx.offAfterPageUnload = removeRouteListener("afterPageUnload");

  // The host fires the three app-route events by calling this global. The
  // return value is the effective target: wx.rewriteRoute may have changed
  // path/query while beforeAppRoute was running.
  globalThis.__qchatRouteEvent = function (name, json) {
    if (!Object.prototype.hasOwnProperty.call(routeListeners, name)) {
      return { ok: false, code: "BRIDGE_INVALID_MESSAGE" };
    }
    var raw = {};
    try { raw = JSON.parse(String(json === undefined ? "{}" : json)); } catch (error) { raw = {}; }
    if (!raw || typeof raw !== "object") raw = {};
    var route = typeof raw.path === "string" && raw.path.length > 0 ? raw.path : raw.route;
    var event = routeFromHost(raw, route, raw.query, raw.openType);
    if (name === "beforeAppRoute") {
      var rewrite = { used: false, target: event };
      pendingRouteRewrite = rewrite;
      try {
        fireRouteListeners(name, event);
      } finally {
        pendingRouteRewrite = null;
      }
      return {
        ok: true,
        path: event.path,
        query: clone(event.query),
        openType: event.openType,
        routeEventId: event.routeEventId,
        rewritten: rewrite.used
      };
    }
    fireRouteListeners(name, event);
    return {
      ok: true,
      path: event.path,
      query: clone(event.query),
      openType: event.openType,
      routeEventId: event.routeEventId
    };
  };

  // Callback-only, synchronous inside onBeforeAppRoute, once per event. The
  // mutation happens before this returns; the callbacks run in a microtask so
  // they behave like every other WeChat success/fail pair.
  wx.rewriteRoute = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    function settle(ok, message) {
      var value = { errMsg: "rewriteRoute:" + (ok ? "ok" : "fail " + message) };
      microtask(function () {
        if (ok) {
          if (typeof opts.success === "function") opts.success(value);
        } else if (typeof opts.fail === "function") {
          opts.fail(value);
        }
        if (typeof opts.complete === "function") opts.complete(value);
      });
    }
    var pending = pendingRouteRewrite;
    if (!pending) return settle(false, "can only rewrite inside wx.onBeforeAppRoute");
    if (pending.used) return settle(false, "the route event is already rewritten");
    var parsed = parseRoutePath(opts.url);
    if (!parsed) {
      if (typeof opts.url !== "string" || opts.url.length === 0) return settle(false, "url must be a non-empty string");
      return settle(false, "url is invalid");
    }
    if (!routeDeclared(parsed.route)) return settle(false, "the target page is not declared");
    var openType = String(pending.target.openType || "");
    if (openType === "navigateBack") return settle(false, "navigateBack cannot be rewritten");
    if (openType === "switchTab" && !isTab(parsed.route)) return settle(false, "switchTab requires a tab page");
    pending.used = true;
    var rewritten = "/" + parsed.route;
    var query = opts.preserveQuery === true ? clone(pending.target.query) : parsed.query;
    pending.target.path = rewritten;
    pending.target.query = query;
    return settle(true, "");
  };

  function channelNavigation(method, url, options, channel) {
    var opts = options && typeof options === "object" ? options : {};
    var route = routeFromUrl(url);
    var events = opts.events;
    if (events && typeof events === "object" && channel) {
      for (var name in events) {
        if (Object.prototype.hasOwnProperty.call(events, name) && typeof events[name] === "function") {
          channel.opener.on(name, events[name]);
        }
      }
    }
    if (route) pendingChannels[route] = channel;
    var promise = globalThis.__qchatCall(method, { url: url });
    var handled = promise.then(function (result) {
      if (route && pendingChannels[route] === channel) delete pendingChannels[route];
      var value = result && typeof result === "object" ? result : {};
      value.eventChannel = channel.opener;
      if (typeof opts.success === "function") opts.success(value);
      if (typeof opts.complete === "function") opts.complete(value);
      return value;
    }, function (error) {
      if (route && pendingChannels[route] === channel) delete pendingChannels[route];
      if (typeof opts.fail === "function") opts.fail(error);
      if (typeof opts.complete === "function") opts.complete(error);
      throw error;
    });
    return handled;
  }
  wx.navigateTo = function (options) {
    var url = requiredString(options, "url");
    return channelNavigation("wx.navigateTo", url, options, eventChannelPair());
  };
  wx.redirectTo = function (options) {
    var params = { url: requiredString(options, "url") };
    return asyncCall("wx.redirectTo", params, options);
  };
  wx.switchTab = function (options) {
    var params = { url: requiredString(options, "url") };
    return asyncCall("wx.switchTab", params, options);
  };
  wx.reLaunch = function (options) {
    var params = { url: requiredString(options, "url") };
    return asyncCall("wx.reLaunch", params, options);
  };
  wx.navigateBack = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.delta !== undefined) params.delta = opts.delta;
    return asyncCall("wx.navigateBack", params, opts);
  };
  // WeChat only allows this from a click handler; the device host enforces the
  // same rule, so a call from onLoad or a timer fails honestly.
  wx.exitMiniProgram = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.exitMiniProgram", {}, opts);
  };
  // The page asks the WebView modal to confirm before it is left. The message
  // belongs to the page that set it: a back from that page asks the user, a
  // forward navigation never does.
  wx.enableAlertBeforeUnload = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.message !== undefined) params.message = opts.message;
    return asyncCall("wx.enableAlertBeforeUnload", params, opts);
  };
  wx.disableAlertBeforeUnload = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.disableAlertBeforeUnload", {}, opts);
  };

  wx.setStorage = function (options) {
    return asyncCall("wx.setStorage", { key: storageKey(options), data: clone(options.data) }, options);
  };
  wx.getStorage = function (options) {
    return asyncCall("wx.getStorage", { key: storageKey(options) }, options);
  };
  wx.removeStorage = function (options) {
    return asyncCall("wx.removeStorage", { key: storageKey(options) }, options);
  };
  wx.clearStorage = function (options) {
    return asyncCall("wx.clearStorage", {}, options);
  };
  wx.setStorageSync = function (key, data) {
    if (typeof key !== "string" || key.length === 0) throw { code: "API_INVALID_ARGUMENT", message: "key must be a non-empty string." };
    return syncCall("wx.setStorageSync", { key: key, data: clone(data) });
  };
  wx.getStorageSync = function (key) {
    if (typeof key !== "string" || key.length === 0) throw { code: "API_INVALID_ARGUMENT", message: "key must be a non-empty string." };
    return syncCall("wx.getStorageSync", { key: key });
  };
  wx.removeStorageSync = function (key) {
    if (typeof key !== "string" || key.length === 0) throw { code: "API_INVALID_ARGUMENT", message: "key must be a non-empty string." };
    return syncCall("wx.removeStorageSync", { key: key });
  };
  wx.clearStorageSync = function () {
    return syncCall("wx.clearStorageSync", {});
  };

  // -------------------------------------------------- batch storage ----
  // WeChat's batch storage APIs (base library 2.25.0) run over the single-key
  // host calls, so a host that already stores keys needs no new capability.
  // One failed key fails the whole call, as WeChat does.
  function batchKeyList(keyList) {
    if (!Array.isArray(keyList)) {
      throw { code: "API_INVALID_ARGUMENT", message: "keyList must be an array of non-empty strings." };
    }
    var keys = [];
    for (var keyIndex = 0; keyIndex < keyList.length; keyIndex += 1) {
      var key = keyList[keyIndex];
      if (typeof key !== "string" || key.length === 0) {
        throw { code: "API_INVALID_ARGUMENT", message: "keyList must be an array of non-empty strings." };
      }
      keys.push(key);
    }
    return keys;
  }
  function batchKvList(kvList) {
    if (!Array.isArray(kvList)) {
      throw { code: "API_INVALID_ARGUMENT", message: "kvList must be an array of { key, value } entries." };
    }
    var entries = [];
    for (var entryIndex = 0; entryIndex < kvList.length; entryIndex += 1) {
      var entry = kvList[entryIndex];
      if (!entry || typeof entry !== "object") {
        throw { code: "API_INVALID_ARGUMENT", message: "kvList must be an array of { key, value } entries." };
      }
      if (typeof entry.key !== "string" || entry.key.length === 0) {
        throw { code: "API_INVALID_ARGUMENT", message: "kvList entries need a non-empty string key." };
      }
      entries.push({ key: entry.key, data: clone(entry.value) });
    }
    return entries;
  }
  function asyncSequence(run, options) {
    var opts = options && typeof options === "object" ? options : {};
    var promise = observe(new Promise(function (resolve, reject) {
      microtask(function () {
        var chain;
        try {
          chain = run();
        } catch (error) {
          reject(error);
          return;
        }
        chain.then(resolve, reject);
      });
    }));
    promise.then(function (result) {
      if (typeof opts.success === "function") opts.success(result);
      if (typeof opts.complete === "function") opts.complete(result);
    }, function (error) {
      if (typeof opts.fail === "function") opts.fail(error);
      if (typeof opts.complete === "function") opts.complete(error);
    });
    return promise;
  }
  wx.batchSetStorageSync = function (kvList) {
    var entries = batchKvList(kvList);
    for (var index = 0; index < entries.length; index += 1) {
      syncCall("wx.setStorageSync", { key: entries[index].key, data: entries[index].data });
    }
  };
  wx.batchGetStorageSync = function (keyList) {
    var keys = batchKeyList(keyList);
    var values = [];
    for (var index = 0; index < keys.length; index += 1) {
      values.push(syncCall("wx.getStorageSync", { key: keys[index] }));
    }
    return values;
  };
  wx.batchSetStorage = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncSequence(function () {
      var entries = batchKvList(opts.kvList);
      var chain = Promise.resolve();
      for (var index = 0; index < entries.length; index += 1) {
        (function (entry) {
          chain = chain.then(function () {
            return asyncCall("wx.setStorage", { key: entry.key, data: entry.data });
          });
        })(entries[index]);
      }
      return chain.then(function () { return { errMsg: "batchSetStorage:ok" }; });
    }, opts);
  };
  wx.batchGetStorage = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncSequence(function () {
      var keys = batchKeyList(opts.keyList);
      var values = [];
      var chain = Promise.resolve();
      for (var index = 0; index < keys.length; index += 1) {
        (function (key) {
          chain = chain.then(function () {
            return asyncCall("wx.getStorage", { key: key }).then(function (result) {
              values.push(result && result.data !== undefined ? result.data : "");
            });
          });
        })(keys[index]);
      }
      // WeChat does not publish the async success payload. QChat returns the
      // values in keyList order, matching batchGetStorageSync.
      return chain.then(function () {
        return { errMsg: "batchGetStorage:ok", dataList: values };
      });
    }, opts);
  };

  wx.request = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    if (cacheManager && cacheActive(cacheManager.cm)) return cacheRequest(cacheManager.cm, opts);
    return taskCall("wx.request", pickRequest(opts), opts, "r");
  };
  wx.createCacheManager = function (options) {
    return createCacheManager(options);
  };

  wx.showToast = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.showToast", { title: requiredString(opts, "title"), icon: opts.icon, duration: opts.duration }, opts);
  };
  wx.hideToast = function (options) {
    return asyncCall("wx.hideToast", {}, options);
  };
  wx.showModal = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.title !== undefined) params.title = opts.title;
    if (opts.content !== undefined) params.content = opts.content;
    if (opts.showCancel !== undefined) params.showCancel = opts.showCancel;
    if (opts.confirmText !== undefined) params.confirmText = opts.confirmText;
    if (opts.cancelText !== undefined) params.cancelText = opts.cancelText;
    return asyncCall("wx.showModal", params, opts);
  };
  wx.showLoading = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.showLoading", { title: requiredString(opts, "title"), mask: opts.mask }, opts);
  };
  wx.hideLoading = function (options) {
    return asyncCall("wx.hideLoading", {}, options);
  };

  wx.setNavigationBarTitle = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.setNavigationBarTitle", { title: requiredString(opts, "title") }, opts);
  };
  // Hides the WebView-drawn "return home" affordance for the page that calls
  // it. The host keeps the flag with the page, so leaving the page drops it.
  wx.hideHomeButton = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.hideHomeButton", {}, opts);
  };
  // The WebView loads the font with FontFace and answers when the file is
  // ready, so the page call settles on the real result, not on the request.
  wx.loadFontFace = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {
      family: requiredString(opts, "family"),
      source: requiredString(opts, "source")
    };
    if (opts.desc !== undefined) params.desc = opts.desc;
    if (opts.global !== undefined) params.global = opts.global;
    if (opts.scopes !== undefined) params.scopes = opts.scopes;
    return asyncCall("wx.loadFontFace", params, opts);
  };
  // The WebView is what actually fetches and decodes the resources, so this
  // forwards the list and settles when every entry preloaded (or the first one
  // failed). The host validates each entry before it reaches the WebView.
  wx.preloadAssets = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var data = opts.data;
    if (!Array.isArray(data) || data.length === 0) {
      throw { code: "API_INVALID_ARGUMENT", message: "data must be a non-empty array." };
    }
    return asyncCall("wx.preloadAssets", { data: data }, opts);
  };
  wx.setNavigationBarColor = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {
      frontColor: requiredString(opts, "frontColor"),
      backgroundColor: requiredString(opts, "backgroundColor"),
    };
    if (opts.animation !== undefined) params.animation = clone(opts.animation);
    return asyncCall("wx.setNavigationBarColor", params, opts);
  };
  wx.setBackgroundColor = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = { backgroundColor: requiredString(opts, "backgroundColor") };
    if (opts.backgroundColorTop !== undefined) params.backgroundColorTop = opts.backgroundColorTop;
    if (opts.backgroundColorBottom !== undefined) params.backgroundColorBottom = opts.backgroundColorBottom;
    return asyncCall("wx.setBackgroundColor", params, opts);
  };
  wx.setBackgroundTextStyle = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.setBackgroundTextStyle", { textStyle: requiredString(opts, "textStyle") }, opts);
  };
  wx.setTabBarStyle = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.color !== undefined) params.color = opts.color;
    if (opts.selectedColor !== undefined) params.selectedColor = opts.selectedColor;
    if (opts.backgroundColor !== undefined) params.backgroundColor = opts.backgroundColor;
    if (opts.borderStyle !== undefined) params.borderStyle = opts.borderStyle;
    return asyncCall("wx.setTabBarStyle", params, opts);
  };
  wx.showTabBar = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.showTabBar", { animation: opts.animation !== false }, opts);
  };
  wx.hideTabBar = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.hideTabBar", { animation: opts.animation !== false }, opts);
  };
  wx.setTabBarItem = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = { index: requiredNumber(opts, "index") };
    if (opts.text !== undefined) params.text = opts.text;
    if (opts.iconPath !== undefined) params.iconPath = opts.iconPath;
    if (opts.selectedIconPath !== undefined) params.selectedIconPath = opts.selectedIconPath;
    return asyncCall("wx.setTabBarItem", params, opts);
  };
  wx.setTabBarBadge = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.setTabBarBadge", {
      index: requiredNumber(opts, "index"),
      text: requiredString(opts, "text"),
    }, opts);
  };
  wx.removeTabBarBadge = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.removeTabBarBadge", { index: requiredNumber(opts, "index") }, opts);
  };
  wx.showTabBarRedDot = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.showTabBarRedDot", { index: requiredNumber(opts, "index") }, opts);
  };
  wx.hideTabBarRedDot = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.hideTabBarRedDot", { index: requiredNumber(opts, "index") }, opts);
  };
  wx.showNavigationBarLoading = function (options) {
    return asyncCall("wx.showNavigationBarLoading", {}, options);
  };
  wx.hideNavigationBarLoading = function (options) {
    return asyncCall("wx.hideNavigationBarLoading", {}, options);
  };
  wx.showActionSheet = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = { itemList: clone(opts.itemList) };
    if (opts.itemColor !== undefined) params.itemColor = opts.itemColor;
    if (opts.alertText !== undefined) params.alertText = opts.alertText;
    return asyncCall("wx.showActionSheet", params, opts);
  };
  wx.getMenuButtonBoundingClientRect = function () {
    return syncCall("wx.getMenuButtonBoundingClientRect", {});
  };

  wx.setClipboardData = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.setClipboardData", { data: requiredString(opts, "data") }, opts);
  };
  wx.getClipboardData = function (options) {
    return asyncCall("wx.getClipboardData", {}, options);
  };

  wx.chooseImage = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.count !== undefined) params.count = opts.count;
    if (opts.sizeType !== undefined) params.sizeType = clone(opts.sizeType);
    if (opts.sourceType !== undefined) params.sourceType = clone(opts.sourceType);
    return asyncCall("wx.chooseImage", params, opts);
  };
  wx.chooseMedia = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.count !== undefined) params.count = opts.count;
    if (opts.mediaType !== undefined) params.mediaType = clone(opts.mediaType);
    if (opts.sourceType !== undefined) params.sourceType = clone(opts.sourceType);
    if (opts.maxDuration !== undefined) params.maxDuration = opts.maxDuration;
    if (opts.camera !== undefined) params.camera = opts.camera;
    return asyncCall("wx.chooseMedia", params, opts);
  };
  wx.scanCode = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.onlyFromCamera !== undefined) params.onlyFromCamera = opts.onlyFromCamera;
    if (opts.scanType !== undefined) params.scanType = clone(opts.scanType);
    return asyncCall("wx.scanCode", params, opts);
  };
  wx.getLocation = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.type !== undefined) params.type = opts.type;
    if (opts.isHighAccuracy !== undefined) params.isHighAccuracy = opts.isHighAccuracy;
    if (opts.highAccuracyExpireTime !== undefined) params.highAccuracyExpireTime = opts.highAccuracyExpireTime;
    return asyncCall("wx.getLocation", params, opts);
  };

  wx.uploadFile = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {
      url: requiredString(opts, "url"),
      filePath: requiredString(opts, "filePath"),
      name: requiredString(opts, "name"),
    };
    if (opts.header !== undefined) params.header = clone(opts.header);
    if (opts.formData !== undefined) params.formData = clone(opts.formData);
    if (opts.timeout !== undefined) params.timeout = opts.timeout;
    return taskCall("wx.uploadFile", params, opts, "u");
  };
  wx.downloadFile = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = { url: requiredString(opts, "url") };
    if (opts.header !== undefined) params.header = clone(opts.header);
    if (opts.timeout !== undefined) params.timeout = opts.timeout;
    return taskCall("wx.downloadFile", params, opts, "d");
  };
  var lastSocketTask = null;
  wx.connectSocket = function (options) {
    var task = socketCall(options);
    lastSocketTask = task;
    return task;
  };
  // The legacy global socket APIs operate on the last socket opened, exactly
  // like WeChat. They return the same Promise the task method returns.
  wx.sendSocketMessage = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    if (!lastSocketTask) return rejectCall("API_FAILED", "No socket is open.", opts);
    return lastSocketTask.send(opts);
  };
  wx.closeSocket = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    if (!lastSocketTask) return rejectCall("API_FAILED", "No socket is open.", opts);
    var task = lastSocketTask;
    lastSocketTask = null;
    return task.close(opts);
  };
  wx.onSocketOpen = function (callback) {
    if (lastSocketTask) lastSocketTask.onOpen(callback);
  };
  wx.onSocketMessage = function (callback) {
    if (lastSocketTask) lastSocketTask.onMessage(callback);
  };
  wx.onSocketError = function (callback) {
    if (lastSocketTask) lastSocketTask.onError(callback);
  };
  wx.onSocketClose = function (callback) {
    if (lastSocketTask) lastSocketTask.onClose(callback);
  };

  // ------------------------------------------------------- raw sockets ----
  wx.createTCPSocket = function () {
    var handlers = taskHandlers();
    var task = { taskId: "" };
    var taskId = registerTask("t", task, handlers);
    task.taskId = taskId;
    installListeners(task, handlers, ["connect", "message", "error", "close", "bindWifi"]);
    task.connect = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      var params = { address: requiredString(opts, "address") };
      if (opts.port !== undefined) params.port = opts.port;
      if (opts.timeout !== undefined) params.timeout = opts.timeout;
      return rawSocketCall(task, "qchat.tcp", "connect", params, opts);
    };
    // WeChat binds a connected socket to the Wi-Fi network. The host owns the
    // native network object; a host without one answers API_UNSUPPORTED, and
    // onBindWifi fires only after a real bind.
    task.bindWifi = function (options) {
      return rawSocketCall(task, "qchat.tcp", "bindWifi", {}, options);
    };
    task.write = function (data, options) {
      var bytes = bytesOf(data);
      if (bytes.length === 0) {
        throw { code: "API_INVALID_ARGUMENT", message: "write needs a non-empty ArrayBuffer." };
      }
      return rawSocketCall(task, "qchat.tcp", "write", { data: base64Encode(bytes) }, options);
    };
    task.close = function (options) {
      delete tasks[taskId];
      return rawSocketCall(task, "qchat.tcp", "close", {}, options);
    };
    task.__ready = asyncCall("wx.createTCPSocket", { socketId: taskId });
    task.__ready.then(null, function () { delete tasks[taskId]; });
    return task;
  };

  wx.createUDPSocket = function () {
    var handlers = taskHandlers();
    var task = { taskId: "" };
    var taskId = registerTask("p", task, handlers);
    task.taskId = taskId;
    installListeners(task, handlers, ["listening", "message", "error", "close"]);
    // WeChat returns the bound port synchronously. The bridge is asynchronous,
    // so an explicit port is echoed back and an ephemeral bind reports the real
    // port through onListening instead of inventing one.
    task.bind = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      var params = {};
      if (opts.address !== undefined) params.address = opts.address;
      if (opts.port !== undefined) params.port = opts.port;
      if (opts.family !== undefined) params.family = opts.family;
      var port = typeof opts.port === "number" ? opts.port : 0;
      rawSocketCall(task, "qchat.udp", "bind", params).then(null, function () {
        if (typeof opts.fail === "function") opts.fail({ code: "API_FAILED", message: "The UDP socket could not bind." });
      });
      return port;
    };
    task.connect = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      var params = { address: requiredString(opts, "address") };
      if (opts.port !== undefined) params.port = opts.port;
      return rawSocketCall(task, "qchat.udp", "connect", params, opts);
    };
    task.write = function (options) { return udpSend(task, options); };
    task.send = function (options) { return udpSend(task, options); };
    task.setTTL = function (ttl) {
      if (typeof ttl !== "number" || ttl < 1 || ttl > 255) {
        throw { code: "API_INVALID_ARGUMENT", message: "ttl must be 1-255." };
      }
      rawSocketCall(task, "qchat.udp", "setTTL", { ttl: ttl }).then(null, function () {});
    };
    task.close = function (options) {
      delete tasks[taskId];
      return rawSocketCall(task, "qchat.udp", "close", {}, options);
    };
    task.__ready = asyncCall("wx.createUDPSocket", { socketId: taskId });
    task.__ready.then(null, function () { delete tasks[taskId]; });
    return task;
  };
  wx.startLocalServiceDiscovery = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.startLocalServiceDiscovery", { serviceType: requiredString(opts, "serviceType") }, opts);
  };
  wx.stopLocalServiceDiscovery = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.stopLocalServiceDiscovery", {}, opts);
  };
  wx.login = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.timeout !== undefined) params.timeout = opts.timeout;
    return asyncCall("wx.login", params, opts);
  };

  // -------------------------------------------------- canvas / camera / map --
  // These APIs are driven from inside the WebView. The service engine keeps a
  // proxy; every drawing or capture action travels over a view.command event
  // and the page never receives a DOM node or an HTML element.
  function parseFontSize(font) {
    var match = /([0-9]+(?:\.[0-9]+)?)px/.exec(String(font || ""));
    return match ? Number(match[1]) : 10;
  }
  // Canvas messages carry the target and, for an offscreen canvas, the pixel
  // size the view needs to create and keep that detached canvas.
  function canvasTargetParams(target, meta, extra) {
    var params = { target: target };
    if (meta) {
      params.offscreen = true;
      params.width = meta.width;
      params.height = meta.height;
    }
    for (var key in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, key)) params[key] = extra[key];
    }
    return params;
  }
  function canvasBridge(target, info) {
    var meta = info && typeof info === "object" ? info : null;
    var queue = [];
    var gradientSeq = 0;
    var patternSeq = 0;
    var fontSize = 10;
    var scheduled = false;
    function push(action) { queue.push(action); }
    function payload(extra) { return canvasTargetParams(target, meta, extra); }
    function flush() {
      var actions = queue.splice(0, queue.length);
      if (actions.length === 0) return Promise.resolve({});
      return asyncCall("qchat.canvas", payload({ actions: actions }));
    }
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      Promise.resolve().then(function () {
        scheduled = false;
        flush();
      });
    }
    function set(key, value) {
      if (value && typeof value === "object" && value.__qchatGradient) {
        push({ op: "setGradient", key: key, id: value.__qchatGradient });
      } else if (value && typeof value === "object" && value.__qchatPattern) {
        push({ op: "setPattern", key: key, id: value.__qchatPattern });
      } else {
        if (key === "font") fontSize = parseFontSize(value);
        push({ op: "set", key: key, value: value });
      }
      schedule();
    }
    function call(method, args) {
      if (method === "measureText") {
        return { width: String(args[0] === undefined ? "" : args[0]).length * fontSize * 0.55 };
      }
      if (method === "getLineDash") return [];
      if (method === "getImageData" || method === "putImageData" || method === "createImageData") {
        throw { code: "API_UNSUPPORTED", message: method + " is not available across the view bridge." };
      }
      push({ op: "call", method: method, args: args });
      schedule();
      return undefined;
    }
    function gradient(kind, args) {
      gradientSeq += 1;
      var id = "g" + gradientSeq;
      push({ op: "gradient", kind: kind, id: id, args: args });
      schedule();
      return {
        __qchatGradient: id,
        addColorStop: function (offset, color) {
          push({ op: "colorStop", id: id, offset: offset, color: color });
          schedule();
        }
      };
    }
    function pattern(image, repetition) {
      patternSeq += 1;
      var id = "p" + patternSeq;
      push({ op: "pattern", id: id, image: image, repetition: repetition });
      schedule();
      return { __qchatPattern: id };
    }
    return {
      push: push,
      schedule: schedule,
      flush: flush,
      set: set,
      call: call,
      gradient: gradient,
      pattern: pattern,
      fontSize: function () { return fontSize; },
      size: function (width, height) {
        if (!meta) return;
        meta.width = width;
        meta.height = height;
      },
      drain: function (clearFirst) {
        var actions = queue.splice(0, queue.length);
        if (clearFirst) actions.unshift({ op: "clear" });
        return actions;
      }
    };
  }
  // Path2D records path commands in the service and replays them inside the
  // WebView, so the object itself never crosses the bridge. WeChat builds a
  // path with Canvas.createPath2D(); the global name is kept for code written
  // against the Canvas 2D API. SVG path data is not supported.
  function Path2D(source) {
    if (source !== undefined && source !== null) {
      throw { code: "API_UNSUPPORTED", message: "Path2D does not accept SVG path data in this runtime." };
    }
    this.__qchatPath = true;
    this.__qchatOps = [];
  }
  function pathRecord(op) {
    return function () {
      this.__qchatOps.push({ op: op, args: Array.prototype.slice.call(arguments) });
    };
  }
  var pathMethods = ["moveTo", "lineTo", "arc", "arcTo", "rect", "ellipse",
    "bezierCurveTo", "quadraticCurveTo", "closePath"];
  for (var pathMethodIndex = 0; pathMethodIndex < pathMethods.length; pathMethodIndex += 1) {
    Path2D.prototype[pathMethods[pathMethodIndex]] = pathRecord(pathMethods[pathMethodIndex]);
  }
  Path2D.prototype.addPath = function (path) {
    if (!path || path.__qchatPath !== true || !Array.isArray(path.__qchatOps)) {
      throw { code: "API_INVALID_ARGUMENT", message: "addPath needs a Path2D created by this runtime." };
    }
    for (var pathIndex = 0; pathIndex < path.__qchatOps.length; pathIndex += 1) {
      var pathEntry = path.__qchatOps[pathIndex];
      this.__qchatOps.push({ op: pathEntry.op, args: Array.prototype.slice.call(pathEntry.args) });
    }
  };
  globalThis.Path2D = Path2D;
  function canvasContext2d(bridge) {
    var context = {};
    var properties = ["fillStyle", "strokeStyle", "lineWidth", "font", "globalAlpha",
      "globalCompositeOperation", "lineCap", "lineJoin", "miterLimit", "shadowBlur",
      "shadowColor", "shadowOffsetX", "shadowOffsetY", "textAlign", "textBaseline",
      "lineDashOffset", "imageSmoothingEnabled"];
    function defineProperty(name) {
      Object.defineProperty(context, name, {
        enumerable: true,
        get: function () { return undefined; },
        set: function (value) { bridge.set(name, value); }
      });
    }
    for (var propertyIndex = 0; propertyIndex < properties.length; propertyIndex += 1) {
      defineProperty(properties[propertyIndex]);
    }
    var methods = ["save", "restore", "beginPath", "closePath", "moveTo", "lineTo",
      "bezierCurveTo", "quadraticCurveTo", "arc", "arcTo", "ellipse", "rect", "fill",
      "stroke", "clip", "fillRect", "strokeRect", "clearRect", "fillText", "strokeText",
      "translate", "rotate", "scale", "transform", "setTransform", "resetTransform",
      "drawImage", "setLineDash"];
    function defineMethod(name) {
      context[name] = function () {
        return bridge.call(name, Array.prototype.slice.call(arguments));
      };
    }
    for (var methodIndex = 0; methodIndex < methods.length; methodIndex += 1) {
      defineMethod(methods[methodIndex]);
    }
    // fill/stroke/clip accept a Path2D built by this runtime. The path's
    // commands travel with the action instead of serialising the object.
    function definePathMethod(name, action) {
      context[name] = function (path) {
        if (path && path.__qchatPath === true) {
          bridge.push({
            op: action,
            ops: path.__qchatOps.slice(0),
            args: Array.prototype.slice.call(arguments, 1)
          });
          bridge.schedule();
          return undefined;
        }
        return bridge.call(name, Array.prototype.slice.call(arguments));
      };
    }
    definePathMethod("fill", "fillPath");
    definePathMethod("stroke", "strokePath");
    definePathMethod("clip", "clipPath");
    // drawImage accepts a Canvas.createImage() handle; the view loads images by
    // source, so the handle travels as its src string.
    var drawImageCall = context.drawImage;
    context.drawImage = function (source) {
      var args = Array.prototype.slice.call(arguments);
      if (source && source.__qchatImage === true) args[0] = source.src;
      return drawImageCall.apply(context, args);
    };
    context.measureText = function (text) {
      return { width: String(text === undefined ? "" : text).length * bridge.fontSize() * 0.55 };
    };
    context.createLinearGradient = function () {
      return bridge.gradient("linear", Array.prototype.slice.call(arguments));
    };
    context.createRadialGradient = function () {
      return bridge.gradient("radial", Array.prototype.slice.call(arguments));
    };
    context.getImageData = function () {
      throw { code: "API_UNSUPPORTED", message: "getImageData is not available across the view bridge." };
    };
    // putImageData sends a Canvas.createImageData buffer to the WebView as
    // base64 inside the same action queue, so it keeps its place between the
    // other draw calls. getImageData stays unsupported: it is synchronous and
    // the bitmap only exists in the WebView.
    context.putImageData = function (image, dx, dy) {
      if (!image || image.__qchatImageData !== true) {
        throw { code: "API_INVALID_ARGUMENT", message: "putImageData needs an ImageData created by this runtime." };
      }
      var px = Number(dx);
      var py = Number(dy);
      if (!isFinite(px) || !isFinite(py)) {
        throw { code: "API_INVALID_ARGUMENT", message: "putImageData needs finite dx and dy." };
      }
      if (!image.data || image.data.length !== image.width * image.height * 4) {
        throw { code: "API_INVALID_ARGUMENT", message: "ImageData bytes must be width * height * 4." };
      }
      var dirty = Array.prototype.slice.call(arguments, 3);
      for (var dirtyIndex = 0; dirtyIndex < dirty.length; dirtyIndex += 1) {
        dirty[dirtyIndex] = Number(dirty[dirtyIndex]);
      }
      bridge.push({
        op: "putImageData",
        image: { width: image.width, height: image.height, data: base64Encode(image.data) },
        args: [px, py].concat(dirty)
      });
      bridge.schedule();
      return undefined;
    };
    return context;
  }
  // The service cannot decode an image, so the WebView loads it and the
  // service keeps the handle. onload/onerror fire with the real size or the
  // load error; drawImage sends the src string the view can load.
  function createImageHandle(target, meta) {
    var image = { __qchatImage: true, width: 0, height: 0, onload: null, onerror: null };
    var source = "";
    var token = 0;
    Object.defineProperty(image, "src", {
      enumerable: true,
      get: function () { return source; },
      set: function (value) {
        source = value === undefined || value === null ? "" : String(value);
        token += 1;
        var current = token;
        image.width = 0;
        image.height = 0;
        if (source.length === 0) return;
        asyncCall("qchat.canvas", canvasTargetParams(target, meta, { image: { src: source } })).then(function (reply) {
          if (current !== token) return;
          image.width = Number(reply && reply.width) || 0;
          image.height = Number(reply && reply.height) || 0;
          if (typeof image.onload === "function") {
            image.onload({ width: image.width, height: image.height, src: source });
          }
        }, function (error) {
          if (current !== token) return;
          if (typeof image.onerror === "function") image.onerror(error);
        });
      }
    });
    return image;
  }
  // TextNode.getBoxesForRange is documented for Skyline, but the WebView already
  // lays text out for real. The service forwards the character range and lets
  // the view return its measured line boxes instead of inventing geometry.
  function textNode(target) {
    return {
      getBoxesForRange: function (start, end, callback) {
        var from = Number(start);
        var to = Number(end);
        if (!isFinite(from) || !isFinite(to) || Math.floor(from) !== from || Math.floor(to) !== to || from < 0 || to < from) {
          throw { code: "API_INVALID_ARGUMENT", message: "getBoxesForRange needs integer offsets with end >= start." };
        }
        if (typeof target !== "string" || target.length === 0) {
          throw { code: "API_INVALID_ARGUMENT", message: "getBoxesForRange needs a text node with an id." };
        }
        var promise = asyncCall("qchat.text", { target: target, start: from, end: to }).then(function (reply) {
          var items = reply && Array.isArray(reply.boxes) ? reply.boxes : [];
          var boxes = [];
          for (var index = 0; index < items.length; index += 1) {
            var box = items[index] || {};
            boxes.push({
              left: Number(box.left) || 0,
              top: Number(box.top) || 0,
              width: Number(box.width) || 0,
              height: Number(box.height) || 0
            });
          }
          return boxes;
        });
        if (typeof callback === "function") promise.then(function (boxes) { callback(boxes); });
        // WeChat returns nothing; the Promise is a QChat addition so a failed
        // measurement is not silently reported as an empty layout.
        return promise;
      }
    };
  }
  function canvasNode(target, result) {
    var bridge = canvasBridge(target);
    var localWidth = Number(result.nodeWidth) || Number(result.width) || 0;
    var localHeight = Number(result.nodeHeight) || Number(result.height) || 0;
    var canvasNodeFrames = Object.create(null);
    var node = {
      __qchatTarget: target,
      __qchatFlush: function () { return bridge.flush(); },
      getContext: function (type) {
        if (type !== "2d") throw { code: "API_UNSUPPORTED", message: "Only the 2d canvas context is supported." };
        return canvasContext2d(bridge);
      },
      createImage: function () {
        return createImageHandle(target, null);
      },
      // Canvas.createImageData builds the pixel buffer in the service; the
      // WebView receives it only when putImageData draws it. Both the
      // (width, height) and (data, width, height) call shapes are accepted.
      createImageData: function () {
        var shape = Array.prototype.slice.call(arguments);
        var origin = null;
        var width;
        var height;
        if (typeof shape[0] === "number") {
          width = shape[0];
          height = shape[1];
          if (shape[2] !== undefined) origin = shape[2];
        } else {
          if (shape[0] !== undefined) origin = shape[0];
          width = shape[1];
          height = shape[2];
        }
        width = Number(width);
        height = Number(height);
        if (!isFinite(width) || !isFinite(height) || width <= 0 || height <= 0 ||
            Math.floor(width) !== width || Math.floor(height) !== height) {
          throw { code: "API_INVALID_ARGUMENT", message: "createImageData needs positive integer width and height." };
        }
        var byteLength = width * height * 4;
        var pixels = new Uint8ClampedArray(byteLength);
        if (origin !== null) {
          var source = bytesOf(origin);
          if (source.length !== byteLength) {
            throw { code: "API_INVALID_ARGUMENT", message: "ImageData bytes must be width * height * 4." };
          }
          for (var pixelIndex = 0; pixelIndex < byteLength; pixelIndex += 1) pixels[pixelIndex] = source[pixelIndex];
        }
        return { __qchatImageData: true, width: width, height: height, data: pixels };
      },
      // Canvas.createPath2D optionally clones an existing path, matching the
      // documented signature; a path from another runtime is rejected.
      createPath2D: function (path) {
        var created = new Path2D();
        if (path !== undefined && path !== null) {
          if (path.__qchatPath !== true) {
            throw { code: "API_INVALID_ARGUMENT", message: "createPath2D needs a Path2D created by this runtime." };
          }
          created.addPath(path);
        }
        return created;
      },
      // Canvas.requestAnimationFrame shares the runtime's 16 ms animation
      // timer. Each node keeps its own ids so cancelAnimationFrame only drops
      // a callback requested through this node.
      requestAnimationFrame: function (callback) {
        if (typeof callback !== "function") {
          throw { code: "API_INVALID_ARGUMENT", message: "requestAnimationFrame needs a callback." };
        }
        var frameId = globalThis.requestAnimationFrame(function (timestamp) {
          delete canvasNodeFrames[frameId];
          callback(timestamp);
        });
        canvasNodeFrames[frameId] = true;
        return frameId;
      },
      cancelAnimationFrame: function (frameId) {
        if (canvasNodeFrames[Number(frameId)] !== true) return;
        delete canvasNodeFrames[Number(frameId)];
        globalThis.cancelAnimationFrame(Number(frameId));
      },
      toDataURL: function (type, quality) {
        return bridge.flush().then(function () {
          return asyncCall("qchat.canvas", {
            target: target,
            export: { fileType: type === "image/jpeg" ? "jpg" : "png", quality: quality }
          });
        }).then(function (reply) { return reply.dataUrl; });
      }
    };
    Object.defineProperty(node, "width", {
      enumerable: true,
      get: function () { return localWidth; },
      set: function (value) {
        localWidth = Math.max(1, Math.round(Number(value) || 0));
        bridge.push({ op: "resize", width: localWidth, height: localHeight });
        bridge.schedule();
      }
    });
    Object.defineProperty(node, "height", {
      enumerable: true,
      get: function () { return localHeight; },
      set: function (value) {
        localHeight = Math.max(1, Math.round(Number(value) || 0));
        bridge.push({ op: "resize", width: localWidth, height: localHeight });
        bridge.schedule();
      }
    });
    return node;
  }
  function queryResult(item, fields, wantContext) {
    if (!item || typeof item !== "object") return item;
    if (wantContext) return { context: nodeContext(item) };
    var result = {};
    for (var key in item) if (Object.prototype.hasOwnProperty.call(item, key)) result[key] = item[key];
    if (fields && fields.node === true && (result.tag === "canvas" || result.tag === "wx-canvas")) {
      result.node = canvasNode(result.id || result.canvasId || "", result);
    } else if (fields && fields.node === true && (result.tag === "text" || result.tag === "wx-text")) {
      result.node = textNode(result.id || "");
    }
    return result;
  }
  // NodesRef.context. Only the canvas and map contexts exist in this runtime;
  // a node type QChat does not render still answers null, like WeChat does for
  // a node that is not there, instead of handing back a fake object.
  function nodeContext(item) {
    var tag = item && typeof item.tag === "string" ? item.tag : "";
    if (tag === "canvas" || tag === "wx-canvas") {
      var canvasId = typeof item.canvasId === "string" && item.canvasId.length > 0
        ? item.canvasId
        : typeof item.id === "string" ? item.id : "";
      return canvasId.length > 0 ? wx.createCanvasContext(canvasId) : null;
    }
    if (tag === "map" || tag === "wx-map") {
      var mapId = typeof item.id === "string" ? item.id : "";
      return mapId.length > 0 ? wx.createMapContext(mapId) : null;
    }
    return null;
  }
  wx.getWindowInfo = function () {
    return syncCall("wx.getWindowInfo", {});
  };
  // The WebView owns the renderer, so only it can report the UserAgent. The
  // device host forwards this as a system view command; a WebView that
  // answers nothing fails instead of inventing a string. WeChat's Promise form
  // resolves to the string while the invoke form receives { userAgent }.
  wx.getRendererUserAgent = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var promise = observe(asyncCall("wx.getRendererUserAgent", {}).then(function (result) {
      var userAgent = result && result.userAgent;
      if (typeof userAgent !== "string" || userAgent.length === 0) {
        throw { code: "API_FAILED", message: "The WebView did not report a UserAgent." };
      }
      return userAgent;
    }));
    promise.then(function (userAgent) {
      var value = { userAgent: userAgent };
      if (typeof opts.success === "function") opts.success(value);
      if (typeof opts.complete === "function") opts.complete(value);
    }, function (error) {
      if (typeof opts.fail === "function") opts.fail(error);
      if (typeof opts.complete === "function") opts.complete(error);
    });
    return promise;
  };
  // wx.getUserCryptoManager is the factory for random values and the user
  // encryption key. QChat owns no entropy source in the service engine, so the
  // bytes come from the WebView's crypto.getRandomValues through a system
  // view command. WeChat allows up to 1 MiB, but a view command reply is capped
  // at 512 KiB and base64 expands the buffer, so QChat accepts at most 262144
  // bytes and refuses more instead of splitting the reply. getLatestUserKey
  // needs WeChat's user-encryption key service, which QChat does not have.
  var userCryptoManager = null;
  wx.getUserCryptoManager = function () {
    if (userCryptoManager !== null) return userCryptoManager;
    userCryptoManager = {
      getRandomValues: function (options) {
        var opts = options && typeof options === "object" ? options : {};
        var length = opts.length;
        if (
          typeof length !== "number" || !isFinite(length) || Math.floor(length) !== length ||
          length < 1 || length > 262144
        ) {
          throw { code: "API_INVALID_ARGUMENT", message: "length must be an integer between 1 and 262144." };
        }
        var promise = observe(asyncCall("qchat.cryptoRandom", { length: length }).then(function (result) {
          var text = result && result.randomValues;
          if (typeof text !== "string" || text.length === 0) {
            throw { code: "API_FAILED", message: "The WebView did not return random values." };
          }
          var bytes = base64Decode(text);
          if (bytes.length !== length) {
            throw { code: "API_FAILED", message: "The WebView returned the wrong number of random bytes." };
          }
          var buffer = new ArrayBuffer(length);
          var view = new Uint8Array(buffer);
          for (var index = 0; index < length; index += 1) view[index] = bytes[index];
          return { randomValues: buffer };
        }));
        promise.then(function (value) {
          if (typeof opts.success === "function") opts.success(value);
          if (typeof opts.complete === "function") opts.complete(value);
        }, function (error) {
          if (typeof opts.fail === "function") opts.fail(error);
          if (typeof opts.complete === "function") opts.complete(error);
        });
        return promise;
      },
      getLatestUserKey: function (options) {
        var opts = options && typeof options === "object" ? options : {};
        var error = {
          code: "API_UNSUPPORTED",
          message: "getLatestUserKey needs WeChat's user encryption key service, which QChat does not have."
        };
        return observe(new Promise(function (resolve, reject) {
          microtask(function () {
            if (typeof opts.fail === "function") opts.fail(error);
            if (typeof opts.complete === "function") opts.complete(error);
            reject(error);
          });
        }));
      }
    };
    return userCryptoManager;
  };
  wx.createSelectorQuery = function () {
    var queries = [];
    var query = {};
    function NodesRef(selector, all, viewport) {
      this.__qchatSelector = selector;
      this.__qchatAll = all;
      this.__qchatViewport = viewport === true;
      this.__qchatFields = {};
      this.__qchatCallback = null;
    }
    // NodesRef methods return the SelectorQuery in WeChat, which is why page
    // code can write select(...).fields(...).exec(...) in one chain. Returning
    // the node itself made .exec undefined even though the query worked.
    NodesRef.prototype.fields = function (fields, callback) {
      this.__qchatFields = fields || {};
      this.__qchatCallback = typeof callback === "function" ? callback : null;
      queries.push(this);
      return query;
    };
    NodesRef.prototype.boundingClientRect = function (callback) {
      return this.fields({ rect: true, size: true }, callback);
    };
    NodesRef.prototype.scrollOffset = function (callback) {
      return this.fields({ scrollOffset: true }, callback);
    };
    NodesRef.prototype.node = function (callback) {
      // The id is the handle the runtime uses to address the node later (a
      // canvas target or a text node range), so it is read with the node.
      return this.fields({ node: true, id: true }, callback);
    };
    NodesRef.prototype.context = function (callback) {
      this.__qchatContext = true;
      return this.fields({ node: true, id: true }, callback);
    };
    query.in = function () { return query; };
    query.select = function (selector) { return new NodesRef(selector, false); };
    // selectNode is the pre-1.4 name for select; older pages still call it and
    // must receive the same NodesRef.
    query.selectNode = function (selector) { return new NodesRef(selector, false); };
    query.selectAll = function (selector) { return new NodesRef(selector, true); };
    query.selectViewport = function () { return new NodesRef("", false, true); };
    query.exec = function (callback) {
      var list = queries.slice(0);
      var promises = [];
      for (var index = 0; index < list.length; index += 1) {
        // A host that cannot answer one node still answers the whole query:
        // WeChat reports the failed node as null so the other callbacks run.
        promises.push(asyncCall("qchat.query", {
          selector: list[index].__qchatSelector,
          all: list[index].__qchatAll,
          viewport: list[index].__qchatViewport === true,
          fields: list[index].__qchatFields
        }).catch(function () { return null; }));
      }
      var promise = Promise.all(promises).then(function (replies) {
        var output = [];
        for (var replyIndex = 0; replyIndex < replies.length; replyIndex += 1) {
          var reply = replies[replyIndex] || {};
          var items = Array.isArray(reply.items) ? reply.items : [];
          var entry;
          if (list[replyIndex].__qchatAll) {
            entry = [];
            for (var itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
              entry.push(queryResult(items[itemIndex], list[replyIndex].__qchatFields, list[replyIndex].__qchatContext === true));
            }
          } else {
            entry = items.length > 0 ? queryResult(items[0], list[replyIndex].__qchatFields, list[replyIndex].__qchatContext === true) : null;
          }
          output.push(entry);
          if (typeof list[replyIndex].__qchatCallback === "function") list[replyIndex].__qchatCallback(entry);
        }
        return output;
      });
      if (typeof callback === "function") {
        promise.then(callback, function () { callback(null); });
      }
      return promise;
    };
    return query;
  };
  var offscreenCanvasSeq = 0;
  // wx.createOffscreenCanvas creates a canvas that has no page node. The
  // service records its draws like any canvas; the view keeps a detached
  // canvas at the requested pixel size. Only the 2d type is available.
  wx.createOffscreenCanvas = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var type = opts.type === undefined ? "2d" : String(opts.type);
    if (type !== "2d") {
      throw { code: "API_UNSUPPORTED", message: "Only the 2d offscreen canvas is supported." };
    }
    function sizeOf(value, name) {
      var size = Number(value);
      if (!isFinite(size) || size <= 0 || Math.floor(size) !== size || size > 16384) {
        throw { code: "API_INVALID_ARGUMENT", message: name + " must be a positive integer up to 16384." };
      }
      return size;
    }
    offscreenCanvasSeq += 1;
    var target = "__qchatOffscreen" + offscreenCanvasSeq;
    var meta = { width: sizeOf(opts.width, "width"), height: sizeOf(opts.height, "height") };
    var bridge = canvasBridge(target, meta);
    var context = null;
    var handle = {
      __qchatTarget: target,
      __qchatOffscreen: true,
      __qchatMeta: function () { return { width: meta.width, height: meta.height }; },
      __qchatFlush: function () { return bridge.flush(); },
      getContext: function (kind) {
        if (kind !== "2d") {
          throw { code: "API_UNSUPPORTED", message: "Only the 2d offscreen canvas context is supported." };
        }
        if (!context) context = canvasContext2d(bridge);
        return context;
      },
      createImage: function () {
        return createImageHandle(target, meta);
      }
    };
    Object.defineProperty(handle, "width", {
      enumerable: true,
      get: function () { return meta.width; },
      set: function (value) {
        meta.width = sizeOf(value, "width");
        bridge.push({ op: "resize", width: meta.width, height: meta.height });
        bridge.schedule();
      }
    });
    Object.defineProperty(handle, "height", {
      enumerable: true,
      get: function () { return meta.height; },
      set: function (value) {
        meta.height = sizeOf(value, "height");
        bridge.push({ op: "resize", width: meta.width, height: meta.height });
        bridge.schedule();
      }
    });
    return handle;
  };
  wx.createCanvasContext = function (canvasId, component) {
    if (typeof canvasId !== "string" || canvasId.length === 0) {
      throw { code: "API_INVALID_ARGUMENT", message: "canvasId must be a non-empty string." };
    }
    var bridge = canvasBridge(canvasId);
    var context = {};
    context.setFillStyle = function (value) { bridge.set("fillStyle", value); return context; };
    context.setStrokeStyle = function (value) { bridge.set("strokeStyle", value); return context; };
    context.setLineWidth = function (value) { bridge.set("lineWidth", value); return context; };
    context.setFontSize = function (value) {
      bridge.push({ op: "fontSize", value: value });
      bridge.schedule();
      return context;
    };
    context.setGlobalAlpha = function (value) { bridge.set("globalAlpha", value); return context; };
    context.setGlobalCompositeOperation = function (value) { bridge.set("globalCompositeOperation", value); return context; };
    context.setLineCap = function (value) { bridge.set("lineCap", value); return context; };
    context.setLineJoin = function (value) { bridge.set("lineJoin", value); return context; };
    context.setMiterLimit = function (value) { bridge.set("miterLimit", value); return context; };
    context.setTextAlign = function (value) { bridge.set("textAlign", value); return context; };
    context.setTextBaseline = function (value) { bridge.set("textBaseline", value); return context; };
    context.setShadow = function (x, y, blur, color) {
      bridge.set("shadowOffsetX", x);
      bridge.set("shadowOffsetY", y);
      bridge.set("shadowBlur", blur);
      bridge.set("shadowColor", color);
      return context;
    };
    context.setLineDash = function (pattern, offset) {
      bridge.call("setLineDash", [pattern, offset]);
      return context;
    };
    var methods = ["save", "restore", "beginPath", "closePath", "moveTo", "lineTo",
      "bezierCurveTo", "quadraticCurveTo", "arc", "arcTo", "rect", "fill", "stroke", "clip",
      "fillRect", "strokeRect", "clearRect", "fillText", "strokeText", "translate",
      "rotate", "scale", "transform", "setTransform", "drawImage"];
    for (var methodIndex = 0; methodIndex < methods.length; methodIndex += 1) {
      (function (name) {
        context[name] = function () {
          bridge.call(name, Array.prototype.slice.call(arguments));
          return context;
        };
      })(methods[methodIndex]);
    }
    context.createLinearGradient = function () {
      return bridge.gradient("linear", Array.prototype.slice.call(arguments));
    };
    context.createCircularGradient = function () {
      return bridge.gradient("radial", Array.prototype.slice.call(arguments));
    };
    context.createPattern = function (image, repetition) {
      return bridge.pattern(image, repetition);
    };
    context.measureText = function (text) {
      return { width: String(text === undefined ? "" : text).length * bridge.fontSize() * 0.55 };
    };
    context.draw = function (reserve, callback) {
      var actions = bridge.drain(reserve !== true);
      var promise = asyncCall("qchat.canvas", { target: canvasId, actions: actions });
      if (typeof callback === "function") {
        promise.then(function (result) { callback(result); }, function (error) { callback(error); });
      }
      return promise;
    };
    return context;
  };
  wx.canvasToTempFilePath = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var target = "";
    if (opts.canvas && typeof opts.canvas.__qchatTarget === "string") target = opts.canvas.__qchatTarget;
    else if (typeof opts.canvasId === "string") target = opts.canvasId;
    if (target.length === 0) {
      throw { code: "API_INVALID_ARGUMENT", message: "canvasId or canvas is required." };
    }
    var flush = opts.canvas && typeof opts.canvas.__qchatFlush === "function"
      ? opts.canvas.__qchatFlush()
      : Promise.resolve();
    var params = {};
    if (opts.destWidth !== undefined) params.destWidth = opts.destWidth;
    if (opts.destHeight !== undefined) params.destHeight = opts.destHeight;
    if (opts.fileType !== undefined) params.fileType = opts.fileType;
    if (opts.quality !== undefined) params.quality = opts.quality;
    var meta = opts.canvas && typeof opts.canvas.__qchatMeta === "function" ? opts.canvas.__qchatMeta() : null;
    var promise = flush.then(function () {
      return asyncCall("qchat.canvas", canvasTargetParams(target, meta, { export: params }));
    }).then(function (reply) {
      return { tempFilePath: reply && reply.dataUrl ? reply.dataUrl : "" };
    });
    if (typeof opts.success === "function") promise.then(opts.success, opts.fail);
    if (typeof opts.complete === "function") promise.then(opts.complete, opts.complete);
    return promise;
  };
  // wx.canvasGetImageData and wx.canvasPutImageData are the legacy canvas
  // pixel APIs. Pixels cross the bridge as base64; the WebView is the only
  // owner of the bitmap, so a missing 2D pixel API fails instead of inventing
  // transparent pixels.
  function canvasPixelTarget(opts) {
    if (opts.canvas && typeof opts.canvas.__qchatTarget === "string") return opts.canvas.__qchatTarget;
    if (typeof opts.canvasId === "string") return opts.canvasId;
    return "";
  }
  function canvasPixelBox(opts) {
    var x = Number(opts.x);
    var y = Number(opts.y);
    var width = Number(opts.width);
    var height = Number(opts.height);
    if (!isFinite(x) || !isFinite(y) || !isFinite(width) || !isFinite(height) ||
        width <= 0 || height <= 0 || Math.floor(width) !== width || Math.floor(height) !== height) {
      throw { code: "API_INVALID_ARGUMENT", message: "x, y, width and height must be valid pixel coordinates." };
    }
    return { x: x, y: y, width: width, height: height };
  }
  wx.canvasGetImageData = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var target = canvasPixelTarget(opts);
    if (target.length === 0) {
      throw { code: "API_INVALID_ARGUMENT", message: "canvasId or canvas is required." };
    }
    var box = canvasPixelBox(opts);
    var meta = opts.canvas && typeof opts.canvas.__qchatMeta === "function" ? opts.canvas.__qchatMeta() : null;
    var flush = opts.canvas && typeof opts.canvas.__qchatFlush === "function"
      ? opts.canvas.__qchatFlush()
      : Promise.resolve();
    var promise = flush.then(function () {
      return asyncCall("qchat.canvas", canvasTargetParams(target, meta, { read: box }));
    }).then(function (reply) {
      var bytes = reply && typeof reply.data === "string" ? base64Decode(reply.data) : [];
      if (bytes.length !== box.width * box.height * 4) {
        throw { code: "API_FAILED", message: "The WebView returned no usable pixel data." };
      }
      return { width: box.width, height: box.height, data: new Uint8ClampedArray(bytes) };
    });
    if (typeof opts.success === "function") promise.then(opts.success, opts.fail);
    if (typeof opts.complete === "function") promise.then(opts.complete, opts.complete);
    return promise;
  };
  wx.canvasPutImageData = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var target = canvasPixelTarget(opts);
    if (target.length === 0) {
      throw { code: "API_INVALID_ARGUMENT", message: "canvasId or canvas is required." };
    }
    var box = canvasPixelBox(opts);
    var bytes = bytesOf(opts.data);
    if (bytes.length !== box.width * box.height * 4) {
      throw { code: "API_INVALID_ARGUMENT", message: "data must hold width * height * 4 bytes." };
    }
    var meta = opts.canvas && typeof opts.canvas.__qchatMeta === "function" ? opts.canvas.__qchatMeta() : null;
    var flush = opts.canvas && typeof opts.canvas.__qchatFlush === "function"
      ? opts.canvas.__qchatFlush()
      : Promise.resolve();
    var promise = flush.then(function () {
      return asyncCall("qchat.canvas", canvasTargetParams(target, meta, {
        write: { x: box.x, y: box.y, width: box.width, height: box.height, data: base64Encode(bytes) }
      }));
    }).then(function () { return undefined; });
    if (typeof opts.success === "function") promise.then(opts.success, opts.fail);
    if (typeof opts.complete === "function") promise.then(opts.complete, opts.complete);
    return promise;
  };
  wx.createCameraContext = function () {
    var context = {};
    context.takePhoto = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return asyncCall("qchat.camera", { cameraId: opts.cameraId, quality: opts.quality }, opts);
    };
    context.startRecord = function () {
      throw { code: "API_UNSUPPORTED", message: "Camera recording is not available in this runtime." };
    };
    context.stopRecord = function () {
      throw { code: "API_UNSUPPORTED", message: "Camera recording is not available in this runtime." };
    };
    context.onCameraFrame = function () {
      throw { code: "API_UNSUPPORTED", message: "Camera frames are not available in this runtime." };
    };
    return context;
  };
  wx.createMapContext = function (mapId, component) {
    if (typeof mapId !== "string" || mapId.length === 0) {
      throw { code: "API_INVALID_ARGUMENT", message: "mapId must be a non-empty string." };
    }
    var context = {};
    function command(name, params, options) {
      var opts = options && typeof options === "object" ? options : {};
      return asyncCall("qchat.map", { mapId: mapId, command: name, params: params || {} }, opts);
    }
    context.getCenterLocation = function (options) { return command("getCenterLocation", {}, options); };
    context.moveToLocation = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return command("moveToLocation", { latitude: opts.latitude, longitude: opts.longitude }, opts);
    };
    context.getRegion = function (options) { return command("getRegion", {}, options); };
    context.getScale = function (options) { return command("getScale", {}, options); };
    context.getRotate = function (options) { return command("getRotate", {}, options); };
    context.getSkew = function (options) { return command("getSkew", {}, options); };
    context.includePoints = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return command("includePoints", { points: clone(opts.points), padding: clone(opts.padding) }, opts);
    };
    context.translateMarker = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return command("translateMarker", {
        markerId: opts.markerId,
        destination: clone(opts.destination),
        autoRotate: opts.autoRotate,
        rotate: opts.rotate,
        duration: opts.duration
      }, opts);
    };
    context.setCenterOffset = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return command("setCenterOffset", { offset: clone(opts.offset) }, opts);
    };
    return context;
  };

  // ------------------------------------------------------------- audio ----
  // InnerAudioContext and BackgroundAudioManager are one object over one host
  // player: this side owns the property bag and the on*/off* handlers, the host
  // owns the real decoder. Every event crosses the task channel, so the page
  // sees canplay/play/timeUpdate exactly as it would from WeChat.
  function audioFail(task, handlers, error) {
    var data = {
      errMsg: error && error.message ? error.message : "audio playback failed",
      errCode: 10001
    };
    var list = handlers.error;
    if (!list) return;
    for (var index = 0; index < list.length; index += 1) {
      try {
        list[index].call(task, data);
      } catch (ignored) {
        // One listener cannot stop the rest.
      }
    }
  }

  function audioCall(task, params, options, handlers) {
    var payload = {};
    for (var key in params) {
      if (params[key] !== undefined) payload[key] = params[key];
    }
    payload.contextId = task.taskId;
    return Promise.resolve(task.__audioReady).then(function () {
      return asyncCall("qchat.audio", payload, options);
    }).then(null, function (error) {
      // InnerAudioContext reports failures through onError, not a rejected
      // promise; the page never awaits these methods.
      if (handlers) audioFail(task, handlers, error);
    });
  }

  function createAudioTask(kind, background) {
    var handlers = taskHandlers();
    var task = { taskId: "" };
    var taskId = registerTask(kind, task, handlers);
    task.taskId = taskId;
    installListeners(task, handlers, [
      "canplay", "play", "pause", "stop", "ended", "timeUpdate", "error",
      "seeking", "seeked", "waiting"
    ]);
    var state = {
      src: "",
      startTime: 0,
      autoplay: false,
      loop: false,
      volume: 1,
      playbackRate: 1,
      obeyMuteSwitch: true,
      duration: 0,
      currentTime: 0,
      buffered: 0,
      paused: true,
      title: "",
      epname: "",
      singer: "",
      coverImgUrl: "",
      webUrl: "",
      protocol: ""
    };
    function define(name, onChange) {
      Object.defineProperty(task, name, {
        enumerable: true,
        configurable: true,
        get: function () { return state[name]; },
        set: function (next) {
          state[name] = next;
          if (onChange) onChange(next);
        }
      });
    }
    for (var nameIndex = 0; nameIndex < 14; nameIndex += 1) {
      define([
        "startTime", "autoplay", "loop", "volume", "playbackRate",
        "obeyMuteSwitch", "duration", "currentTime", "buffered", "paused",
        "title", "epname", "singer", "coverImgUrl"
      ][nameIndex]);
    }
    define("webUrl");
    define("protocol");
    function playNow() {
      if (!state.src) return;
      audioCall(task, {
        op: "play",
        src: state.src,
        startTime: state.startTime,
        loop: state.loop,
        volume: state.volume,
        playbackRate: state.playbackRate,
        obeyMuteSwitch: state.obeyMuteSwitch,
        background: background
      }, null, handlers);
    }
    Object.defineProperty(task, "src", {
      enumerable: true,
      configurable: true,
      get: function () { return state.src; },
      set: function (next) {
        state.src = typeof next === "string" ? next : "";
        // A background manager starts as soon as src is set; an inner context
        // starts when autoplay is on. Nothing plays otherwise.
        if (state.src && (background || state.autoplay === true)) playNow();
      }
    });
    task.play = playNow;
    task.pause = function () {
      audioCall(task, { op: "pause" }, null, handlers);
    };
    task.stop = function () {
      audioCall(task, { op: "stop" }, null, handlers);
    };
    task.seek = function (position) {
      var value = typeof position === "number" && isFinite(position) && position >= 0 ? position : 0;
      state.currentTime = value;
      audioCall(task, { op: "seek", position: value }, null, handlers);
    };
    task.destroy = function () {
      delete tasks[taskId];
      audioCall(task, { op: "destroy" }, null, handlers);
    };
    task.__audioReady = asyncCall("qchat.audio", { contextId: taskId, op: "open", background: background });
    task.__audioReady.then(null, function () { delete tasks[taskId]; });
    return task;
  }

  wx.createInnerAudioContext = function () {
    return createAudioTask("a", false);
  };
  var backgroundAudioManager = null;
  wx.getBackgroundAudioManager = function () {
    if (!backgroundAudioManager) backgroundAudioManager = createAudioTask("b", true);
    return backgroundAudioManager;
  };
  wx.setInnerAudioOption = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.mixWithOther !== undefined) params.mixWithOther = opts.mixWithOther;
    if (opts.obeyMuteSwitch !== undefined) params.obeyMuteSwitch = opts.obeyMuteSwitch;
    if (opts.speakerOn !== undefined) params.speakerOn = opts.speakerOn;
    return asyncCall("wx.setInnerAudioOption", params, opts);
  };
  wx.getAvailableAudioSources = function (options) {
    return asyncCall("wx.getAvailableAudioSources", {}, options);
  };

  wx.getFileSystemManager = function () {
    return fileSystemManager();
  };

  // --------------------------------------------------------- file system ----
  // The page-facing manager, its Stats objects and the top-level saved-file
  // APIs all live in the engine. Every operation crosses the single qchat.fs
  // bridge; the host owns the sandbox and the real files, this side owns the
  // argument shapes and the text encodings.
  function fsEncoding(encoding) {
    return encoding === undefined || encoding === null || encoding === ""
      ? "utf8"
      : String(encoding).toLowerCase();
  }

  function fsUtf8Encode(text) {
    var bytes = [];
    for (var index = 0; index < text.length; index += 1) {
      var code = text.charCodeAt(index);
      if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
        var next = text.charCodeAt(index + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
          index += 1;
        }
      }
      if (code < 0x80) bytes.push(code);
      else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
      else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
      else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    }
    return bytes;
  }

  function fsUtf8Decode(bytes) {
    var text = "";
    var index = 0;
    while (index < bytes.length) {
      var first = bytes[index];
      index += 1;
      if (first < 0x80) {
        text += String.fromCharCode(first);
      } else if (first < 0xe0) {
        text += String.fromCharCode(((first & 31) << 6) | (bytes[index] & 63));
        index += 1;
      } else if (first < 0xf0) {
        text += String.fromCharCode(((first & 15) << 12) | ((bytes[index] & 63) << 6) | (bytes[index + 1] & 63));
        index += 2;
      } else {
        var code = ((first & 7) << 18) | ((bytes[index] & 63) << 12) | ((bytes[index + 1] & 63) << 6) | (bytes[index + 2] & 63);
        index += 3;
        code -= 0x10000;
        text += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 1023));
      }
    }
    return text;
  }

  function fsEncode(text, encoding) {
    var enc = fsEncoding(encoding);
    var source = String(text);
    var bytes = [];
    var index;
    if (enc === "utf8" || enc === "utf-8") return fsUtf8Encode(source);
    if (enc === "base64") return base64Decode(source);
    if (enc === "hex") {
      for (index = 0; index + 1 < source.length; index += 2) {
        bytes.push(parseInt(source.substr(index, 2), 16));
      }
      return bytes;
    }
    if (enc === "ucs2" || enc === "ucs-2" || enc === "utf16le" || enc === "utf-16le") {
      for (index = 0; index < source.length; index += 1) {
        var unit = source.charCodeAt(index);
        bytes.push(unit & 255, (unit >> 8) & 255);
      }
      return bytes;
    }
    if (enc === "latin1" || enc === "binary") {
      for (index = 0; index < source.length; index += 1) bytes.push(source.charCodeAt(index) & 255);
      return bytes;
    }
    if (enc === "ascii") {
      for (index = 0; index < source.length; index += 1) bytes.push(source.charCodeAt(index) & 127);
      return bytes;
    }
    throw { code: "API_INVALID_ARGUMENT", message: "Unsupported encoding: " + encoding };
  }

  function fsDecode(bytes, encoding) {
    var enc = fsEncoding(encoding);
    var text = "";
    var index;
    if (enc === "utf8" || enc === "utf-8") return fsUtf8Decode(bytes);
    if (enc === "base64") return base64Encode(bytes);
    if (enc === "hex") {
      for (index = 0; index < bytes.length; index += 1) {
        text += (bytes[index] < 16 ? "0" : "") + bytes[index].toString(16);
      }
      return text;
    }
    if (enc === "ucs2" || enc === "ucs-2" || enc === "utf16le" || enc === "utf-16le") {
      for (index = 0; index + 1 < bytes.length; index += 2) {
        text += String.fromCharCode(bytes[index] | (bytes[index + 1] << 8));
      }
      return text;
    }
    if (enc === "latin1" || enc === "binary") {
      for (index = 0; index < bytes.length; index += 1) text += String.fromCharCode(bytes[index]);
      return text;
    }
    if (enc === "ascii") {
      for (index = 0; index < bytes.length; index += 1) text += String.fromCharCode(bytes[index] & 127);
      return text;
    }
    throw { code: "API_INVALID_ARGUMENT", message: "Unsupported encoding: " + encoding };
  }

  function fsDataBytes(data, encoding) {
    if (typeof data === "string") return fsEncode(data, encoding);
    return bytesOf(data);
  }

  function fsArrayBuffer(bytes) {
    var buffer = new ArrayBuffer(bytes.length);
    var view = new Uint8Array(buffer);
    for (var index = 0; index < bytes.length; index += 1) view[index] = bytes[index];
    return buffer;
  }

  function fsStats(stat) {
    var value = stat && typeof stat === "object" ? stat : {};
    var mode = typeof value.mode === "number" ? value.mode : 0;
    return {
      mode: mode,
      size: typeof value.size === "number" ? value.size : 0,
      lastAccessedTime: typeof value.lastAccessedTime === "number" ? value.lastAccessedTime : 0,
      lastModifiedTime: typeof value.lastModifiedTime === "number" ? value.lastModifiedTime : 0,
      isDirectory: function () { return (mode & 61440) === 16384; },
      isFile: function () { return (mode & 61440) === 32768; }
    };
  }

  function fsParams(op, values) {
    return Object.assign({ op: op }, values || {});
  }

  function fsAsync(op, params, options, map) {
    var opts = options && typeof options === "object" ? options : {};
    var promise = observe(globalThis.__qchatCall("qchat.fs", fsParams(op, params)));
    var mapped = promise.then(function (result) {
      return map ? map(result && typeof result === "object" ? result : {}) : (result || {});
    });
    observe(mapped);
    if (typeof opts.success === "function" || typeof opts.fail === "function" || typeof opts.complete === "function") {
      mapped.then(function (result) {
        if (typeof opts.success === "function") opts.success(result);
        if (typeof opts.complete === "function") opts.complete(result);
      }, function (error) {
        if (typeof opts.fail === "function") opts.fail(error);
        if (typeof opts.complete === "function") opts.complete(error);
      });
    }
    return mapped;
  }

  function fsSync(op, params) {
    return syncCall("qchat.fs", fsParams(op, params));
  }

  function fsDataParams(data, encoding) {
    var bytes = fsDataBytes(data, encoding);
    return { dataBase64: base64Encode(bytes), encoding: encoding };
  }

  function fsManagerReadResult(result, buffer, offset) {
    var bytes = base64Decode(typeof result.dataBase64 === "string" ? result.dataBase64 : "");
    if (typeof ArrayBuffer !== "undefined" && buffer instanceof ArrayBuffer) {
      var view = new Uint8Array(buffer);
      for (var index = 0; index < bytes.length && offset + index < view.length; index += 1) {
        view[offset + index] = bytes[index];
      }
    }
    return { bytesRead: result.bytesRead || 0, arrayBuffer: buffer, errMsg: result.errMsg };
  }

  function fsManagerReadFileResult(result, encoding) {
    var bytes = base64Decode(typeof result.dataBase64 === "string" ? result.dataBase64 : "");
    return {
      data: encoding === undefined ? fsArrayBuffer(bytes) : fsDecode(bytes, encoding),
      errMsg: result.errMsg
    };
  }

  var fileSystemManagerValue = null;
  function fileSystemManager() {
    if (fileSystemManagerValue !== null) return fileSystemManagerValue;
    var manager = {};

    manager.access = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("access", { path: opts.path }, opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.accessSync = function (path) {
      fsSync("accessSync", { path: path });
    };
    manager.appendFile = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("appendFile", Object.assign({ filePath: opts.filePath }, fsDataParams(opts.data, opts.encoding)), opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.appendFileSync = function (filePath, data, encoding) {
      fsSync("appendFileSync", Object.assign({ filePath: filePath }, fsDataParams(data, encoding)));
    };
    manager.close = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("close", { fd: opts.fd }, opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.closeSync = function (fd) {
      fsSync("closeSync", { fd: fd });
    };
    manager.copyFile = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("copyFile", { srcPath: opts.srcPath, destPath: opts.destPath }, opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.copyFileSync = function (srcPath, destPath) {
      fsSync("copyFileSync", { srcPath: srcPath, destPath: destPath });
    };
    manager.fstat = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("fstat", { fd: opts.fd }, opts, function (result) {
        return { stats: fsStats(result.stat), errMsg: result.errMsg };
      });
    };
    manager.fstatSync = function (fd) {
      return fsStats(fsSync("fstatSync", { fd: fd }).stat);
    };
    manager.ftruncate = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("ftruncate", { fd: opts.fd, length: opts.length }, opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.ftruncateSync = function (fd, length) {
      fsSync("ftruncateSync", { fd: fd, length: length });
    };
    manager.getFileInfo = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("getFileInfo", { filePath: opts.filePath, digestAlgorithm: opts.digestAlgorithm }, opts, function (result) {
        var value = { size: result.size || 0, errMsg: result.errMsg };
        if (result.digest !== undefined) value.digest = result.digest;
        return value;
      });
    };
    manager.getSavedFileList = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("getSavedFileList", {}, opts, function (result) {
        return { fileList: result.fileList || [], errMsg: result.errMsg };
      });
    };
    manager.mkdir = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("mkdir", { dirPath: opts.dirPath, recursive: opts.recursive === true }, opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.mkdirSync = function (dirPath, recursive) {
      fsSync("mkdirSync", { dirPath: dirPath, recursive: recursive === true });
    };
    manager.open = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("open", { filePath: opts.filePath, flag: opts.flag }, opts, function (result) {
        return { fd: result.fd, errMsg: result.errMsg };
      });
    };
    manager.openSync = function (filePath, flag) {
      return fsSync("openSync", { filePath: filePath, flag: flag }).fd;
    };
    manager.read = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      var buffer = opts.arrayBuffer;
      var offset = typeof opts.offset === "number" ? opts.offset : 0;
      var length = typeof opts.length === "number"
        ? opts.length
        : (typeof ArrayBuffer !== "undefined" && buffer instanceof ArrayBuffer ? buffer.byteLength - offset : 0);
      if (typeof ArrayBuffer === "undefined" || !(buffer instanceof ArrayBuffer)) {
        return rejectCall("API_INVALID_ARGUMENT", "arrayBuffer must be an ArrayBuffer.", opts);
      }
      var params = { fd: opts.fd, offset: offset, length: length };
      if (typeof opts.position === "number") params.position = opts.position;
      return fsAsync("read", params, opts, function (result) {
        return fsManagerReadResult(result, buffer, offset);
      });
    };
    manager.readSync = function (fd, arrayBuffer, offset, length, position) {
      if (typeof ArrayBuffer === "undefined" || !(arrayBuffer instanceof ArrayBuffer)) {
        throw { code: "API_INVALID_ARGUMENT", message: "arrayBuffer must be an ArrayBuffer." };
      }
      var start = typeof offset === "number" ? offset : 0;
      var count = typeof length === "number" ? length : arrayBuffer.byteLength - start;
      var params = { fd: fd, offset: start, length: count };
      if (typeof position === "number") params.position = position;
      var result = fsSync("readSync", params);
      fsManagerReadResult(result, arrayBuffer, start);
      return result.bytesRead || 0;
    };
    manager.readCompressedFile = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("readCompressedFile", {
        filePath: opts.filePath,
        compressionAlgorithm: opts.compressionAlgorithm
      }, opts, function (result) {
        return { data: fsArrayBuffer(base64Decode(typeof result.dataBase64 === "string" ? result.dataBase64 : "")), errMsg: result.errMsg };
      });
    };
    manager.readCompressedFileSync = function (filePath, compressionAlgorithm) {
      return fsArrayBuffer(base64Decode(fsSync("readCompressedFileSync", {
        filePath: filePath,
        compressionAlgorithm: compressionAlgorithm
      }).dataBase64 || ""));
    };
    manager.readFile = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      var params = { filePath: opts.filePath };
      if (typeof opts.position === "number") params.position = opts.position;
      if (typeof opts.length === "number") params.length = opts.length;
      return fsAsync("readFile", params, opts, function (result) {
        return fsManagerReadFileResult(result, opts.encoding);
      });
    };
    manager.readFileSync = function (filePath, encoding, position, length) {
      var params = { filePath: filePath };
      if (typeof position === "number") params.position = position;
      if (typeof length === "number") params.length = length;
      return fsManagerReadFileResult(fsSync("readFileSync", params), encoding).data;
    };
    manager.readZipEntry = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      var request = [];
      var all = opts.entries === "all" ? "all" : opts.entries;
      if (Array.isArray(all)) {
        for (var index = 0; index < all.length; index += 1) {
          var entry = all[index] && typeof all[index] === "object" ? all[index] : {};
          var item = { path: entry.path };
          if (entry.encoding !== undefined) item.encoding = entry.encoding;
          if (typeof entry.position === "number") item.position = entry.position;
          if (typeof entry.length === "number") item.length = entry.length;
          request.push(item);
        }
      }
      return fsAsync("readZipEntry", {
        filePath: opts.filePath,
        entries: all === "all" ? "all" : request,
        encoding: opts.encoding
      }, opts, function (result) {
        var source = result.entries && typeof result.entries === "object" ? result.entries : {};
        var entries = {};
        for (var key in source) {
          if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
          var value = source[key] && typeof source[key] === "object" ? source[key] : {};
          var bytes = base64Decode(typeof value.dataBase64 === "string" ? value.dataBase64 : "");
          var entryEncoding = opts.encoding;
          if (Array.isArray(all)) {
            for (var entryIndex = 0; entryIndex < all.length; entryIndex += 1) {
              if (all[entryIndex] && all[entryIndex].path === key && all[entryIndex].encoding !== undefined) {
                entryEncoding = all[entryIndex].encoding;
              }
            }
          }
          var out = { data: entryEncoding === undefined ? fsArrayBuffer(bytes) : fsDecode(bytes, entryEncoding) };
          if (value.errMsg !== undefined) out.errMsg = value.errMsg;
          entries[key] = out;
        }
        return { entries: entries, errMsg: result.errMsg };
      });
    };
    manager.readdir = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("readdir", { dirPath: opts.dirPath }, opts, function (result) {
        return { files: result.files || [], errMsg: result.errMsg };
      });
    };
    manager.readdirSync = function (dirPath) {
      return fsSync("readdirSync", { dirPath: dirPath }).files || [];
    };
    manager.removeSavedFile = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("removeSavedFile", { filePath: opts.filePath }, opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.rename = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("rename", { oldPath: opts.oldPath, newPath: opts.newPath }, opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.renameSync = function (oldPath, newPath) {
      fsSync("renameSync", { oldPath: oldPath, newPath: newPath });
    };
    manager.rmdir = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("rmdir", { dirPath: opts.dirPath, recursive: opts.recursive === true }, opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.rmdirSync = function (dirPath, recursive) {
      fsSync("rmdirSync", { dirPath: dirPath, recursive: recursive === true });
    };
    manager.saveFile = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("saveFile", { tempFilePath: opts.tempFilePath }, opts, function (result) {
        return { savedFilePath: result.savedFilePath, errMsg: result.errMsg };
      });
    };
    manager.saveFileSync = function (tempFilePath) {
      return fsSync("saveFileSync", { tempFilePath: tempFilePath }).savedFilePath;
    };
    manager.stat = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("stat", { path: opts.path, recursive: opts.recursive === true }, opts, function (result) {
        return { stats: fsStats(result.stat), errMsg: result.errMsg };
      });
    };
    manager.statSync = function (path, recursive) {
      return fsStats(fsSync("statSync", { path: path, recursive: recursive === true }).stat);
    };
    manager.truncate = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("truncate", { filePath: opts.filePath, length: opts.length }, opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.truncateSync = function (filePath, length) {
      fsSync("truncateSync", { filePath: filePath, length: length });
    };
    manager.unlink = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("unlink", { filePath: opts.filePath }, opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.unlinkSync = function (filePath) {
      fsSync("unlinkSync", { filePath: filePath });
    };
    manager.unzip = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("unzip", { zipFilePath: opts.zipFilePath, targetPath: opts.targetPath }, opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.write = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      var params = Object.assign({ fd: opts.fd }, fsDataParams(opts.data, opts.encoding));
      if (typeof opts.offset === "number") params.offset = opts.offset;
      if (typeof opts.length === "number") params.length = opts.length;
      if (typeof opts.position === "number") params.position = opts.position;
      return fsAsync("write", params, opts, function (result) {
        return { bytesWritten: result.bytesWritten || 0, errMsg: result.errMsg };
      });
    };
    manager.writeSync = function (fd, data, offset, length, position, encoding) {
      var params = Object.assign({ fd: fd }, fsDataParams(data, encoding));
      if (typeof offset === "number") params.offset = offset;
      if (typeof length === "number") params.length = length;
      if (typeof position === "number") params.position = position;
      return fsSync("writeSync", params).bytesWritten || 0;
    };
    manager.writeFile = function (options) {
      var opts = options && typeof options === "object" ? options : {};
      return fsAsync("writeFile", Object.assign({ filePath: opts.filePath }, fsDataParams(opts.data, opts.encoding)), opts, function (result) {
        return { errMsg: result.errMsg };
      });
    };
    manager.writeFileSync = function (filePath, data, encoding) {
      fsSync("writeFileSync", Object.assign({ filePath: filePath }, fsDataParams(data, encoding)));
    };

    fileSystemManagerValue = manager;
    return manager;
  }

  // Top-level saved-file APIs. They share the manager's qchat.fs operations.
  wx.saveFile = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return fsAsync("saveFile", { tempFilePath: opts.tempFilePath }, opts, function (result) {
      return { savedFilePath: result.savedFilePath, errMsg: result.errMsg };
    });
  };
  wx.getSavedFileList = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return fsAsync("getSavedFileList", {}, opts, function (result) {
      return { fileList: result.fileList || [], errMsg: result.errMsg };
    });
  };
  wx.getSavedFileInfo = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return fsAsync("getSavedFileInfo", { filePath: opts.filePath }, opts, function (result) {
      return { size: result.size || 0, createTime: result.createTime || 0, errMsg: result.errMsg };
    });
  };
  wx.removeSavedFile = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return fsAsync("removeSavedFile", { filePath: opts.filePath }, opts, function (result) {
      return { errMsg: result.errMsg };
    });
  };
  wx.getFileInfo = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return fsAsync("getFileInfo", { filePath: opts.filePath, digestAlgorithm: opts.digestAlgorithm }, opts, function (result) {
      var value = { size: result.size || 0, errMsg: result.errMsg };
      if (result.digest !== undefined) value.digest = result.digest;
      return value;
    });
  };
  wx.openDocument = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return fsAsync("openDocument", {
      filePath: opts.filePath,
      fileType: opts.fileType,
      showMenu: opts.showMenu === true
    }, opts, function (result) {
      return { errMsg: result.errMsg };
    });
  };
  wx.saveFileToDisk = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return fsAsync("saveFileToDisk", { filePath: opts.filePath }, opts, function (result) {
      return { errMsg: result.errMsg };
    });
  };

  wx.getSystemInfoSync = function () {
    return syncCall("wx.getSystemInfoSync", {});
  };
  wx.getSystemInfo = function (options) {
    return asyncFromSync("wx.getSystemInfoSync", {}, options);
  };
  wx.getSystemInfoAsync = function (options) {
    return asyncFromSync("wx.getSystemInfoSync", {}, options);
  };
  wx.getDeviceInfo = function () {
    return syncCall("wx.getDeviceInfo", {});
  };
  // WeChat returns the documented "unknown" values (-1 / 0) when it has no
  // benchmark for the device. QChat keeps the same contract and reports what
  // the host actually measured instead of inventing a score.
  wx.getDeviceBenchmarkInfo = function (options) {
    return asyncFromSync("wx.getDeviceBenchmarkInfo", {}, options);
  };
  wx.getAppBaseInfo = function () {
    return syncCall("wx.getAppBaseInfo", {});
  };
  wx.getLaunchOptionsSync = function () {
    return clone(launchOptions);
  };
  wx.getEnterOptionsSync = function () {
    return clone(launchOptions);
  };
  wx.getAccountInfoSync = function () {
    return syncCall("wx.getAccountInfoSync", {});
  };
  wx.getAppAuthorizeSetting = function () {
    return syncCall("wx.getAppAuthorizeSetting", {});
  };
  wx.getSystemSetting = function () {
    return syncCall("wx.getSystemSetting", {});
  };
  // The host opens the platform settings screens; QChat must never report
  // success for a screen it did not open, so the Dart bridge answers the call.
  wx.openAppAuthorizeSetting = function (options) {
    return asyncCall("wx.openAppAuthorizeSetting", {}, options);
  };
  wx.openSystemBluetoothSetting = function (options) {
    return asyncCall("wx.openSystemBluetoothSetting", {}, options);
  };

  wx.getStorageInfoSync = function () {
    return syncCall("wx.getStorageInfoSync", {});
  };
  wx.getStorageInfo = function (options) {
    return asyncFromSync("wx.getStorageInfoSync", {}, options);
  };
  wx.getNetworkType = function (options) {
    return asyncCall("wx.getNetworkType", {}, options);
  };
  wx.getBatteryInfoSync = function () {
    return syncCall("wx.getBatteryInfoSync", {});
  };
  wx.getBatteryInfo = function (options) {
    return asyncFromSync("wx.getBatteryInfoSync", {}, options);
  };
  wx.getSetting = function (options) {
    return asyncCall("wx.getSetting", {}, options);
  };
  wx.checkSession = function (options) {
    return asyncCall("wx.checkSession", {}, options);
  };

  // ------------------------------------------------------------ base64 ----
  function bytesOf(value) {
    if (value === null || value === undefined) return [];
    if (typeof ArrayBuffer !== "undefined" && value instanceof ArrayBuffer) {
      return Array.prototype.slice.call(new Uint8Array(value));
    }
    if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(value)) {
      return Array.prototype.slice.call(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    }
    if (Array.isArray(value)) return value.slice();
    return [];
  }
  wx.arrayBufferToBase64 = function (buffer) {
    return base64Encode(bytesOf(buffer));
  };
  wx.base64ToArrayBuffer = function (text) {
    var bytes = base64Decode(text);
    var buffer = new ArrayBuffer(bytes.length);
    var view = new Uint8Array(buffer);
    for (var index = 0; index < bytes.length; index += 1) view[index] = bytes[index];
    return buffer;
  };
  // The URL is a real data URL, so an image or video component can load the
  // bytes without a second host round trip. The MIME type is sniffed from the
  // magic bytes; unknown formats fall back to a generic binary type.
  function sniffMime(bytes) {
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
    if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
      return "image/webp";
    }
    return "application/octet-stream";
  }
  wx.createBufferURL = function (buffer) {
    var bytes = bytesOf(buffer);
    return "data:" + sniffMime(bytes) + ";base64," + base64Encode(bytes);
  };
  wx.revokeBufferURL = function (url) {
    // A data URL holds no host resource; releasing it is a no-op, but the
    // argument is still validated so a typo fails at the call site.
    if (typeof url !== "string" || url.length === 0) {
      throw { code: "API_INVALID_ARGUMENT", message: "url must be a non-empty string." };
    }
  };
  // WeChat gives every Mini App a user file directory rooted at wxfile://usr.
  // QChat has no file system bridge yet, so this is the documented path value
  // but nothing can read or write it until wx.getFileSystemManager exists.
  wx.env = { USER_DATA_PATH: "wxfile://usr" };
  wx.nextTick = function (callback) {
    if (typeof callback !== "function") throw { code: "API_INVALID_ARGUMENT", message: "callback must be a function." };
    microtask(callback);
  };

  // --------------------------------------------------------- animation ----
  var ANIMATION_METHODS = ["translateX", "translateY", "translateZ", "translate", "translate3d",
    "rotate", "rotateX", "rotateY", "rotateZ", "rotate3d", "scale", "scaleX", "scaleY",
    "scaleZ", "scale3d", "skew", "skewX", "skewY", "matrix", "matrix3d",
    "top", "right", "bottom", "left", "opacity", "backgroundColor", "width", "height"];
  wx.createAnimation = function (options) {
    var defaults = options && typeof options === "object" ? options : {};
    var steps = [];
    var current = [];
    var animation = {};
    function transitionOf(option) {
      var value = option && typeof option === "object" ? option : {};
      return {
        duration: value.duration === undefined ? (defaults.duration === undefined ? 400 : defaults.duration) : value.duration,
        delay: value.delay === undefined ? (defaults.delay === undefined ? 0 : defaults.delay) : value.delay,
        timingFunction: value.timingFunction === undefined
          ? (defaults.timingFunction === undefined ? "linear" : defaults.timingFunction)
          : value.timingFunction
      };
    }
    for (var methodIndex = 0; methodIndex < ANIMATION_METHODS.length; methodIndex += 1) {
      (function (type) {
        animation[type] = function () {
          current.push({ type: type, args: Array.prototype.slice.call(arguments) });
          return animation;
        };
      })(ANIMATION_METHODS[methodIndex]);
    }
    animation.step = function (option) {
      steps.push({ animates: current, option: { transition: transitionOf(option) } });
      current = [];
      return animation;
    };
    animation.export = function () {
      return { actions: clone(steps) };
    };
    return animation;
  };

  // ------------------------------------------------------ managers ----
  // WeChat's client updater, plugin marketplace and cross-Mini-Program referrer
  // page have no QChat equivalent: there is no WeChat client to update, no
  // plugin package to manage and no Mini Program jump that could name a
  // referrer page. They fail loudly instead of returning a manager that can
  // never deliver an event or pretending the message was sent.
  wx.updateWeChatApp = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return observe(new Promise(function (resolve, reject) {
      microtask(function () {
        var error = { code: "API_UNSUPPORTED", message: "wx.updateWeChatApp is not available because QChat is not the WeChat client." };
        if (typeof opts.fail === "function") opts.fail(error);
        if (typeof opts.complete === "function") opts.complete(error);
        reject(error);
      });
    }));
  };
  wx.getPluginUpdateManager = function () {
    throw { code: "API_UNSUPPORTED", message: "wx.getPluginUpdateManager is not available because QChat has no plugin marketplace." };
  };
  wx.postMessageToReferrerPage = function () {
    throw { code: "API_UNSUPPORTED", message: "wx.postMessageToReferrerPage is not available because QChat has no referrer page." };
  };
  wx.getUpdateManager = function () {
    var listeners = { check: [], ready: [], failed: [] };
    function add(name, callback) {
      if (typeof callback === "function") listeners[name].push(callback);
      return manager;
    }
    var manager = {
      onCheckForUpdate: function (callback) { return add("check", callback); },
      onUpdateReady: function (callback) { return add("ready", callback); },
      onUpdateFailed: function (callback) { return add("failed", callback); },
      applyUpdate: function () { return undefined; }
    };
    return manager;
  };
  // ------------------------------------------------------ performance ----
  // Real entries only: appLaunch/route/firstRender and evaluateScript for the
  // modules the host evaluates. Paint and package-download entries need data
  // the WebView does not report yet, so they are never invented.
  var performanceOrigin = Date.now();
  var performanceEntries = [];
  var performanceBufferSize = 30;
  var performanceWatchers = [];
  var PERFORMANCE_SUPPORTED = ["navigation", "render", "script"];
  var appLaunchRecorded = false;
  var launchCompletedAt = 0;
  function performanceNow() { return Date.now() - performanceOrigin; }
  function performanceEntry(name, entryType, startTime, duration, extra) {
    var entry = {
      name: name,
      entryType: entryType,
      startTime: startTime,
      duration: duration
    };
    if (extra && typeof extra === "object") {
      for (var key in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, key) && extra[key] !== undefined) {
          entry[key] = extra[key];
        }
      }
    }
    return entry;
  }
  function performanceFilter(entries, name, entryType) {
    var result = [];
    for (var index = 0; index < entries.length; index += 1) {
      var entry = entries[index];
      if (name !== null && name !== undefined && entry.name !== name) continue;
      if (entryType !== undefined && entry.entryType !== entryType) continue;
      result.push(entry);
    }
    return result;
  }
  function performanceList(entries) {
    return {
      getEntries: function () { return entries.slice(); },
      getEntriesByName: function (name, entryType) {
        return performanceFilter(entries, name, entryType);
      },
      getEntriesByType: function (entryType) {
        return performanceFilter(entries, null, entryType);
      }
    };
  }
  function trimPerformanceEntries() {
    while (performanceEntries.length > performanceBufferSize) performanceEntries.shift();
  }
  function notifyPerformanceWatchers(entry) {
    for (var index = 0; index < performanceWatchers.length; index += 1) {
      var watcher = performanceWatchers[index];
      if (watcher.types.indexOf(entry.entryType) === -1) continue;
      watcher.queue.push(entry);
      if (watcher.scheduled) continue;
      watcher.scheduled = true;
      (function (current) {
        nativeSetTimeout(function () {
          current.scheduled = false;
          var batch = current.queue.splice(0, current.queue.length);
          if (batch.length === 0) return;
          try { current.callback.call(null, performanceList(batch)); } catch (error) { /* observer */ }
        }, 0);
      })(watcher);
    }
  }
  function recordPerformance(name, entryType, startTime, duration, extra) {
    var entry = performanceEntry(name, entryType, startTime, duration, extra);
    performanceEntries.push(entry);
    trimPerformanceEntries();
    notifyPerformanceWatchers(entry);
    return entry;
  }
  globalThis.__qchatRecordScript = function (json) {
    var raw = null;
    try { raw = JSON.parse(String(json)); } catch (error) { raw = null; }
    if (!raw || typeof raw !== "object") return { ok: false, code: "API_INVALID_ARGUMENT" };
    var duration = typeof raw.duration === "number" && isFinite(raw.duration) && raw.duration >= 0
      ? raw.duration : 0;
    var fileList = [];
    if (Array.isArray(raw.fileList)) {
      for (var index = 0; index < raw.fileList.length; index += 1) {
        if (typeof raw.fileList[index] === "string") fileList.push(raw.fileList[index]);
      }
    }
    recordPerformance(
      "evaluateScript",
      "script",
      Math.max(0, performanceNow() - duration),
      duration,
      {
        moduleName: typeof raw.moduleName === "string" ? raw.moduleName : "APP",
        fileList: fileList
      }
    );
    return { ok: true };
  };
  function performanceManager() {
    var performance = {};
    performance.now = function () { return performanceNow(); };
    performance.timeOrigin = performanceOrigin;
    performance.memory = undefined;
    performance.getEntries = function () { return performanceEntries.slice(); };
    performance.getEntriesByName = function (name, entryType) {
      return performanceFilter(performanceEntries, name, entryType);
    };
    performance.getEntriesByType = function (entryType) {
      return performanceFilter(performanceEntries, null, entryType);
    };
    performance.setBufferSize = function (size) {
      if (typeof size !== "number" || !isFinite(size) || size < 0) {
        throw { code: "API_INVALID_ARGUMENT", message: "setBufferSize needs a non-negative number." };
      }
      performanceBufferSize = Math.floor(size);
      trimPerformanceEntries();
    };
    performance.createObserver = function (callback) {
      if (typeof callback !== "function") {
        throw { code: "API_INVALID_ARGUMENT", message: "createObserver needs a callback." };
      }
      var watcher = {
        callback: callback,
        types: [],
        queue: [],
        scheduled: false,
        observed: false
      };
      var observer = {
        supportedEntryTypes: PERFORMANCE_SUPPORTED.slice(),
        observe: function (options) {
          if (!options || typeof options !== "object") {
            throw { code: "API_INVALID_ARGUMENT", message: "observe needs options." };
          }
          var types;
          if (options.type !== undefined && options.entryTypes !== undefined) {
            throw { code: "API_INVALID_ARGUMENT", message: "observe takes either type or entryTypes." };
          }
          if (typeof options.type === "string") types = [options.type];
          else if (Array.isArray(options.entryTypes)) types = options.entryTypes.slice();
          else throw { code: "API_INVALID_ARGUMENT", message: "observe needs type or entryTypes." };
          for (var index = 0; index < types.length; index += 1) {
            if (typeof types[index] !== "string" || PERFORMANCE_SUPPORTED.indexOf(types[index]) === -1) {
              throw { code: "API_INVALID_ARGUMENT", message: "unknown performance entry type." };
            }
          }
          watcher.types = types;
          if (!watcher.observed) {
            watcher.observed = true;
            performanceWatchers.push(watcher);
          }
        },
        disconnect: function () {
          var at = performanceWatchers.indexOf(watcher);
          if (at !== -1) performanceWatchers.splice(at, 1);
          watcher.observed = false;
          watcher.types = [];
          watcher.queue.length = 0;
        }
      };
      return observer;
    };
    return performance;
  }
  var performanceObject = null;
  wx.getPerformance = function () {
    if (performanceObject === null) performanceObject = performanceManager();
    return performanceObject;
  };
  // QChat keeps one WebView loaded for the whole session (ADR 011/018), so the
  // next page reuses a warm WebView instead of creating a second one. The host
  // acknowledges that state; it does not claim to have preloaded a new view.
  wx.preloadWebview = function (options) {
    return asyncCall("wx.preloadWebview", {}, options);
  };
  function logManager() {
    function log(level) {
      return function () {
        try { console[level].apply(console, Array.prototype.slice.call(arguments)); } catch (error) { /* console */ }
      };
    }
    return {
      log: log("log"),
      info: log("log"),
      warn: log("warn"),
      error: log("error"),
      debug: log("log"),
      setFilterMsg: function () { return undefined; },
      addFilterMsg: function () { return undefined; }
    };
  }
  function logValue(value) {
    if (typeof value === "string") return value;
    try {
      var json = JSON.stringify(value);
      if (typeof json === "string") return json;
    } catch (error) { /* circular values fall back to String */ }
    try { return String(value); } catch (error) { return "[unprintable]"; }
  }
  function logText(values) {
    var parts = [];
    for (var index = 0; index < values.length; index += 1) parts.push(logValue(values[index]));
    return parts.join(" ");
  }
  function utf8Size(text) {
    var bytes = 0;
    for (var index = 0; index < text.length; index += 1) {
      var code = text.charCodeAt(index);
      if (code < 0x80) bytes += 1;
      else if (code < 0x800) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff) { bytes += 4; index += 1; }
      else bytes += 3;
    }
    return bytes;
  }
  // WeChat reports one realtime log per page as at most 5 KB and 200 calls.
  // QChat keeps the same bounded cache and forwards each line to the host as a
  // realtimeLog message; it has no WeChat realtime-log backend.
  var REALTIME_MAX_BYTES = 5 * 1024;
  var REALTIME_MAX_LOGS = 200;
  var realtimeLog = null;
  function realtimeLogManager() {
    var size = 0;
    var count = 0;
    var page = "";
    var primaryFilter = "";
    var extraFilters = [];
    function filterList() {
      var filters = [];
      if (primaryFilter) filters.push(primaryFilter);
      for (var index = 0; index < extraFilters.length; index += 1) filters.push(extraFilters[index]);
      return filters;
    }
    function emit(level, values, tagName, tagFilters) {
      var text = logText(values);
      var bytes = utf8Size(text);
      if (count >= REALTIME_MAX_LOGS || size + bytes > REALTIME_MAX_BYTES) return;
      size += bytes;
      count += 1;
      var filters = filterList();
      if (Array.isArray(tagFilters)) {
        for (var index = 0; index < tagFilters.length; index += 1) filters.push(tagFilters[index]);
      }
      post("realtimeLog", {
        level: level,
        message: text,
        tag: tagName,
        page: page,
        filterMsg: filters
      });
    }
    var manager = {};
    manager.info = function () { emit("info", arguments, null, null); };
    manager.warn = function () { emit("warn", arguments, null, null); };
    manager.error = function () { emit("error", arguments, null, null); };
    manager.setFilterMsg = function (msg) {
      if (typeof msg === "string") primaryFilter = msg.slice(0, 1024);
    };
    manager.addFilterMsg = function (msg) {
      if (typeof msg === "string" && extraFilters.length < 32) extraFilters.push(msg.slice(0, 1024));
    };
    manager.in = function (pageInstance) {
      page = pageInstance && typeof pageInstance.route === "string" ? pageInstance.route : "";
    };
    manager.getCurrentState = function () {
      return {
        size: size,
        maxSize: REALTIME_MAX_BYTES,
        logCount: count,
        maxLogCount: REALTIME_MAX_LOGS
      };
    };
    manager.tag = function (tagName) {
      if (typeof tagName !== "string" || tagName.length === 0) {
        throw { code: "API_INVALID_ARGUMENT", message: "tag needs a non-empty string." };
      }
      var tagFilter = "";
      var tagAdditions = [];
      function tagFilters() {
        var filters = [];
        if (tagFilter) filters.push(tagFilter);
        for (var index = 0; index < tagAdditions.length; index += 1) filters.push(tagAdditions[index]);
        return filters;
      }
      function tagLog(level, values) {
        if (values.length === 0 || typeof values[0] !== "string") {
          throw { code: "API_INVALID_ARGUMENT", message: "A tag log needs a string key." };
        }
        var parts = [];
        for (var index = 0; index + 1 < values.length; index += 2) {
          if (typeof values[index] !== "string") {
            throw { code: "API_INVALID_ARGUMENT", message: "A tag log key must be a string." };
          }
          parts.push(values[index] + "=" + logValue(values[index + 1]));
        }
        if (values.length % 2 === 1) parts.push(logValue(values[values.length - 1]));
        emit(level, parts, tagName, tagFilters());
      }
      var tagged = {};
      tagged.info = function () { tagLog("info", arguments); };
      tagged.warn = function () { tagLog("warn", arguments); };
      tagged.error = function () { tagLog("error", arguments); };
      tagged.setFilterMsg = function (msg) {
        tagFilter = typeof msg === "string" ? msg.slice(0, 1024) : "";
      };
      tagged.addFilterMsg = function (msg) {
        if (typeof msg === "string" && tagAdditions.length < 32) tagAdditions.push(msg.slice(0, 1024));
      };
      return tagged;
    };
    return manager;
  }
  wx.getLogManager = function () { return logManager(); };
  wx.getRealtimeLogManager = function () {
    if (realtimeLog === null) realtimeLog = realtimeLogManager();
    return realtimeLog;
  };
  wx.setEnableDebug = function () { return undefined; };

  // ------------------------------------------------------ observers ----
  wx.createIntersectionObserver = function (_component, options) {
    return pageIntersectionObserver(options);
  };
  // Media query observers are evaluated against the window the host actually
  // measured. The view reports a resize with the new size, which refreshes
  // every live observer. The service never calls window.matchMedia, because
  // the service engine has no DOM window.
  var mediaQueryObservers = [];
  function windowMetrics() {
    var info = null;
    try { info = syncCall("wx.getWindowInfo", {}); } catch (error) { info = null; }
    var width = Number(info && info.windowWidth);
    var height = Number(info && info.windowHeight);
    if (!(width > 0 && height > 0)) {
      var legacy = null;
      try { legacy = syncCall("wx.getSystemInfoSync", {}); } catch (error) { legacy = null; }
      if (!(width > 0)) width = Number(legacy && legacy.windowWidth);
      if (!(height > 0)) height = Number(legacy && legacy.windowHeight);
    }
    return { width: width > 0 ? width : 0, height: height > 0 ? height : 0 };
  }
  function mediaQueryMatches(descriptor, size) {
    var d = descriptor && typeof descriptor === "object" ? descriptor : {};
    if (typeof d.minWidth === "number" && size.width < d.minWidth) return false;
    if (typeof d.maxWidth === "number" && size.width > d.maxWidth) return false;
    if (typeof d.minHeight === "number" && size.height < d.minHeight) return false;
    if (typeof d.maxHeight === "number" && size.height > d.maxHeight) return false;
    if (typeof d.width === "number" && size.width !== d.width) return false;
    if (typeof d.height === "number" && size.height !== d.height) return false;
    if (typeof d.orientation === "string") {
      if (!(size.width > 0 && size.height > 0)) return false;
      if (d.orientation !== (size.width > size.height ? "landscape" : "portrait")) return false;
    }
    return true;
  }
  function publishMediaQuery(entry, size) {
    var matches = mediaQueryMatches(entry.descriptor, size);
    if (entry.matches === matches) return;
    entry.matches = matches;
    try { entry.callback({ matches: matches }); } catch (error) { /* observed callback */ }
  }
  function refreshMediaQueries(width, height) {
    var size = {
      width: Number(width) > 0 ? Number(width) : 0,
      height: Number(height) > 0 ? Number(height) : 0
    };
    for (var index = 0; index < mediaQueryObservers.length; index += 1) {
      publishMediaQuery(mediaQueryObservers[index], size);
    }
  }
  wx.createMediaQueryObserver = function (_component) {
    var observer = {};
    observer.observe = function (descriptor, callback) {
      if (!descriptor || typeof descriptor !== "object" || typeof callback !== "function") return observer;
      var entry = { descriptor: clone(descriptor), callback: callback, matches: undefined, owner: observer };
      mediaQueryObservers.push(entry);
      publishMediaQuery(entry, windowMetrics());
      return observer;
    };
    observer.disconnect = function () {
      for (var index = mediaQueryObservers.length - 1; index >= 0; index -= 1) {
        if (mediaQueryObservers[index].owner === observer) mediaQueryObservers.splice(index, 1);
      }
    };
    return observer;
  };

  // ------------------------------------------------------ page APIs ----
  function currentPage() { return stack[stack.length - 1] || null; }
  function pageCommand(command, params) {
    return asyncCall("qchat.page", { command: command, params: params || {} });
  }
  wx.pageScrollTo = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.scrollTop !== undefined) params.scrollTop = opts.scrollTop;
    if (opts.scrollLeft !== undefined) params.scrollLeft = opts.scrollLeft;
    if (opts.duration !== undefined) params.duration = opts.duration;
    if (opts.selector !== undefined) params.selector = opts.selector;
    return pageCommand("scrollTo", params);
  };
  wx.startPullDownRefresh = function (options) {
    var page = currentPage();
    var promise = pageCommand("startPullDownRefresh", {});
    if (page && typeof pageOptions(page).onPullDownRefresh === "function") {
      try { pageOptions(page).onPullDownRefresh.call(page); } catch (error) { /* page handler */ }
    }
    if (options && typeof options === "object" && typeof options.success === "function") {
      promise.then(options.success, options.fail);
    }
    return promise;
  };
  wx.stopPullDownRefresh = function (options) {
    var promise = pageCommand("stopPullDownRefresh", {});
    if (options && typeof options === "object" && typeof options.success === "function") {
      promise.then(options.success, options.fail);
    }
    return promise;
  };

  // ------------------------------------------------------- canIUse ----
  function capabilityFor(name) {
    for (var index = 0; index < COMPONENT_CAPABILITIES.length; index += 1) {
      if (COMPONENT_CAPABILITIES[index].name === name) return COMPONENT_CAPABILITIES[index];
    }
    return null;
  }
  wx.canIUse = function (key) {
    if (typeof key !== "string" || key.length === 0 || key.length > 256) return false;
    var parts = key.split(".");
    if (parts[0] === "wx") parts.shift();
    if (parts.length === 0) return false;
    if (parts.length === 1) {
      return typeof wx[parts[0]] === "function" || capabilityFor(parts[0]) !== null;
    }
    if (typeof wx[parts[0]] === "function") {
      if (parts.length === 2) return true;
      // Result-field claims: the host returns the documented system fields.
      if (parts[1] === "return" || parts[1] === "success") {
        return ["getSystemInfoSync", "getSystemInfo"].indexOf(parts[0]) !== -1;
      }
      // Option-object claims are only true where the API really accepts it.
      return false;
    }
    var component = capabilityFor(parts[0]);
    if (!component) return false;
    if (parts.length === 2) return component.properties.indexOf(parts[1]) !== -1;
    if (parts.length === 3) {
      if (component.properties.indexOf(parts[1]) === -1) return false;
      var values = PROPERTY_VALUES[parts[0] + "." + parts[1]];
      return Array.isArray(values) && values.indexOf(parts[2]) !== -1;
    }
    return false;
  };

  wx.onThemeChange = function (callback) {
    if (typeof callback !== "function") throw { code: "API_INVALID_ARGUMENT", message: "callback must be a function." };
    if (themeListeners.indexOf(callback) === -1) themeListeners.push(callback);
  };
  wx.offThemeChange = function (callback) {
    if (callback === undefined) {
      themeListeners.length = 0;
      return;
    }
    if (typeof callback !== "function") throw { code: "API_INVALID_ARGUMENT", message: "callback must be a function." };
    var index = themeListeners.indexOf(callback);
    if (index !== -1) themeListeners.splice(index, 1);
  };

  // QChat hosts a Mini Program in one standalone context, which is WeChat's
  // "default" API category; there is no native-functionalized, browse-only,
  // embedded or chat-tool context to switch into. The change listeners are real
  // registrations, but the category never changes here, so no event fires.
  var apiCategoryListeners = [];
  wx.getApiCategory = function () {
    return "default";
  };
  wx.onApiCategoryChange = function (callback) {
    if (typeof callback !== "function") throw { code: "API_INVALID_ARGUMENT", message: "callback must be a function." };
    if (apiCategoryListeners.indexOf(callback) === -1) apiCategoryListeners.push(callback);
  };
  wx.offApiCategoryChange = function (callback) {
    if (callback === undefined) {
      apiCategoryListeners.length = 0;
      return;
    }
    if (typeof callback !== "function") throw { code: "API_INVALID_ARGUMENT", message: "callback must be a function." };
    var index = apiCategoryListeners.indexOf(callback);
    if (index !== -1) apiCategoryListeners.splice(index, 1);
  };

  // QChat-namespaced surface. Only APIs QChat owns live here; WeChat APIs keep
  // their wx.* name and never move into this namespace (ADR 006, ADR 015).
  var qchat = {};
  qchat.setColorScheme = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("qchat.setColorScheme", { colorScheme: requiredString(opts, "colorScheme") }, opts);
  };
  globalThis.qchat = qchat;

  globalThis.wx = wx;
})();
`;
