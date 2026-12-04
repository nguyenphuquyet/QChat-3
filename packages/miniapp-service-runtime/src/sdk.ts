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
  var appListeners = { error: [], unhandled: [], notFound: [], show: [], hide: [] };
  var routeListeners = {
    beforePageLoad: [], afterPageLoad: [], beforePageUnload: [], afterPageUnload: [],
    beforeAppRoute: [], appRoute: [], appRouteDone: []
  };
  var lazyLoadListeners = [];
  var audioInterruptionListeners = { begin: [], end: [] };
  var apiCategoryListeners = [];
  var apiCategory = "default";
  var networkStatusListeners = [];
  var keyboardHeightListeners = [];
  // Performance entries live in the engine, not in the host: wx.getPerformance()
  // must answer synchronously and a page can mark before the first render.
  var perfOrigin = Date.now();
  var perfBufferSize = 1024;
  var perfEntries = [];
  var perfObservers = [];
  var idleSeq = 0;
  var idleHandles = Object.create(null);
  var timers = new Set();
  var calls = Object.create(null);
  var callSeq = 0;
  // Task objects (upload/download/socket) live here; the host addresses them by
  // the id the SDK generated, never by a host handle (ADR 015).
  var tasks = Object.create(null);
  var taskSeq = { u: 0, d: 0, w: 0, p: 0 };
  var nativeSetTimeout = globalThis.setTimeout;
  var nativeClearTimeout = globalThis.clearTimeout;
  var nativeSetInterval = globalThis.setInterval;
  var nativeClearInterval = globalThis.clearInterval;
  var MAX_STACK = Number(host.maxPageStack) || 10;
  var TAB_PAGES = Array.isArray(host.tabPages) ? host.tabPages.slice() : [];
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
  function binaryString(bytes) {
    var text = "";
    for (var index = 0; index < bytes.length; index += 1) text += String.fromCharCode(bytes[index]);
    return text;
  }
  // The engine's text codec: the file manager and the string/ArrayBuffer APIs
  // need UTF-8 without depending on TextEncoder, which QuickJS may not ship.
  function utf8Encode(input) {
    var source = String(input);
    var bytes = [];
    for (var index = 0; index < source.length; index += 1) {
      var code = source.charCodeAt(index);
      if (code >= 55296 && code <= 56319 && index + 1 < source.length) {
        var next = source.charCodeAt(index + 1);
        if (next >= 56320 && next <= 57343) {
          code = 65536 + ((code - 55296) << 10) + (next - 56320);
          index += 1;
        }
      }
      if (code < 128) bytes.push(code);
      else if (code < 2048) bytes.push(192 | (code >> 6), 128 | (code & 63));
      else if (code < 65536) bytes.push(224 | (code >> 12), 128 | ((code >> 6) & 63), 128 | (code & 63));
      else bytes.push(240 | (code >> 18), 128 | ((code >> 12) & 63), 128 | ((code >> 6) & 63), 128 | (code & 63));
    }
    return bytes;
  }
  function utf8Decode(bytes) {
    var text = "";
    for (var index = 0; index < bytes.length;) {
      var first = bytes[index];
      index += 1;
      var code = 65533;
      if (first < 128) code = first;
      else if ((first & 224) === 192 && index < bytes.length) {
        code = ((first & 31) << 6) | (bytes[index] & 63);
        index += 1;
      } else if ((first & 240) === 224 && index + 1 < bytes.length) {
        code = ((first & 15) << 12) | ((bytes[index] & 63) << 6) | (bytes[index + 1] & 63);
        index += 2;
      } else if ((first & 248) === 240 && index + 2 < bytes.length) {
        code = ((first & 7) << 18) | ((bytes[index] & 63) << 12) |
          ((bytes[index + 1] & 63) << 6) | (bytes[index + 2] & 63);
        index += 3;
      }
      if (code > 65535) {
        code -= 65536;
        text += String.fromCharCode(55296 + (code >> 10), 56320 + (code & 1023));
      } else {
        text += String.fromCharCode(code);
      }
    }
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

  function setData(patch, callback) {
    var page = stack[stack.length - 1];
    if (!page) throw new Error("setData without a page");
    if (!patch || typeof patch !== "object") throw new Error("setData needs an object");
    for (var key in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) applyPath(page.data, key, clone(patch[key]));
    }
    if (page.__qchatGrouping) {
      // groupSetData paints once, after the callback returns.
      if (!page.__qchatGroupPatch) page.__qchatGroupPatch = {};
      for (var groupedKey in patch) {
        if (Object.prototype.hasOwnProperty.call(patch, groupedKey)) {
          page.__qchatGroupPatch[groupedKey] = clone(patch[groupedKey]);
        }
      }
    } else if (opened.has(page.pageId)) {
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
    componentDefs[host.currentRoute] = withBehaviors(options || {});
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
    // Keep the composed chain so this.hasBehavior(behavior) can answer for a
    // direct or nested behavior without re-walking the definitions.
    merged.__qchatBehaviors = seen.slice();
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

  function callLifecycle(def, instance, name) {
    var lifetimes = def && def.lifetimes;
    var callback = (lifetimes && typeof lifetimes[name] === "function" && lifetimes[name]) ||
      (typeof def[name] === "function" && def[name]) || null;
    if (callback) callback.call(instance);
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
        if (!instance.__mounting) {
          post("component.setData", { key: instance.key, path: instance.path, data: clone(instance.data) });
        }
        return { ok: true };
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
      instance.selectOwnerComponent = function () {
        var owners = ancestorComponentKeys(instance.key);
        for (var ownerIndex = 0; ownerIndex < owners.length; ownerIndex += 1) {
          var owner = componentInstances[owners[ownerIndex]];
          if (owner) return owner;
        }
        return null;
      };
      instance.hasBehavior = function (behavior) {
        return instance.__qchatBehaviors.indexOf(behavior) !== -1;
      };
      instance.getPageId = function () {
        return pageId;
      };
      instance.clearAnimation = function (selector, callback) {
        var target = typeof selector === "string" ? selector : "";
        var done = typeof selector === "function" ? selector : callback;
        var promise = pageCommand("clearAnimation", { selector: target });
        if (typeof done === "function") promise.then(done, done);
        return promise;
      };
      instance.createSelectorQuery = function () {
        return wx.createSelectorQuery();
      };
      instance.__qchatBehaviors = def.__qchatBehaviors || [];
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
    methods[handler].call(instance, normalizeEvent(message.event || {}));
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

  function taskCall(method, params, options, kind) {
    var handlers = taskHandlers();
    var task = { taskId: "" };
    var taskId = registerTask(kind, task, handlers);
    task.taskId = taskId;
    task.onProgressUpdate = function (callback) {
      if (typeof callback === "function") handlers.progress = callback;
    };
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

  globalThis.__qchatTaskEvent = function (taskId, event, json) {
    var entry = tasks[String(taskId)];
    if (!entry) return { ok: false, code: "BRIDGE_PAGE_CLOSED" };
    var data = json ? JSON.parse(String(json)) : {};
    var handler = entry.handlers[String(event)];
    // close and error end the task; a later event is ignored.
    if (event === "close" || event === "error") delete tasks[String(taskId)];
    if (typeof handler === "function") {
      try {
        handler.call(entry.task, data);
      } catch (error) {
        // A task listener must not break the host notification.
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
    routeEvent("beforePageUnload", page.route, page.options, page);
    if (typeof options.onHide === "function") options.onHide.call(page);
    if (typeof options.onUnload === "function") options.onUnload.call(page);
    opened.delete(page.pageId);
    post("page.close", { pageId: page.pageId, route: page.route });
    routeEvent("afterPageUnload", page.route, page.options, page);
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
      if (targets.length === 0) return;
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
        var base = relative.kind === "selector" && relativeRect
          ? {
            left: relativeRect.left,
            top: relativeRect.top,
            right: relativeRect.right,
            bottom: relativeRect.bottom
          }
          : viewport;
        // WeChat's margins expand the reference area: negative space outside the
        // viewport or the relative node still counts as visible.
        var margins = relative.margins || {};
        var frame = {
          left: Number(base.left) - (Number(margins.left) || 0),
          top: Number(base.top) - (Number(margins.top) || 0),
          right: Number(base.right) + (Number(margins.right) || 0),
          bottom: Number(base.bottom) + (Number(margins.bottom) || 0)
        };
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
    var options = pageDefs[route];
    if (!options) return { ok: false, code: "NAVIGATION_INVALID_ROUTE" };
    if (stack.length >= MAX_STACK) return { ok: false, code: "NAVIGATION_STACK_LIMIT" };
    var navigationStart = Date.now();
    if (hidePrevious !== false) {
      var previous = stack[stack.length - 1];
      if (previous && typeof pageOptions(previous).onHide === "function") pageOptions(previous).onHide.call(previous);
    }
    routeEvent("beforeAppRoute", route, query);
    routeEvent("beforePageLoad", route, query);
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
    page.getOpenerEventChannel = function () { return page.__qchatOpenerChannel; };
    page.getPageId = function () { return pageId; };
    page.getTabBar = function () { return null; };
    page.groupSetData = function (callback) {
      if (typeof callback !== "function") return;
      page.__qchatGroupDepth = (page.__qchatGroupDepth || 0) + 1;
      page.__qchatGrouping = true;
      try {
        callback();
      } finally {
        page.__qchatGroupDepth -= 1;
        if (page.__qchatGroupDepth > 0) return;
        page.__qchatGrouping = false;
        var patch = page.__qchatGroupPatch || {};
        page.__qchatGroupPatch = null;
        if (opened.has(page.pageId) && Object.keys(patch).length > 0) {
          post("page.setData", { pageId: page.pageId, patch: clone(patch), data: clone(page.data) });
        }
      }
    };
    page.clearAnimation = function (selector, callback) {
      var target = typeof selector === "string" ? selector : "";
      var done = typeof selector === "function" ? selector : callback;
      var promise = pageCommand("clearAnimation", { selector: target });
      if (typeof done === "function") promise.then(done, done);
      return promise;
    };
    page.createSelectorQuery = function () { return wx.createSelectorQuery(); };
    page.createIntersectionObserver = function (observerOptions) { return pageIntersectionObserver(observerOptions); };
    page.selectComponent = function (selector) { return selectComponents(pageId, selector, false); };
    page.selectAllComponents = function (selector) { return selectComponents(pageId, selector, true); };
    stack.push(page);
    try {
      if (typeof options.onLoad === "function") options.onLoad.call(page, clone(query || {}));
      if (typeof options.onShow === "function") options.onShow.call(page);
    } catch (cause) {
      stack.pop();
      throw cause;
    }
    post("page.open", { pageId: pageId, route: route, data: clone(page.data) });
    opened.add(pageId);
    perfAdd(route, "navigation", navigationStart - perfOrigin, Date.now() - navigationStart);
    routeEvent("afterPageLoad", route, query, page);
    routeEvent("appRoute", route, query, page);
    // onReady runs after the first render. The host handles page.open
    // synchronously, so a zero-delay task is after the page is on screen.
    nativeSetTimeout(function () {
      if (!opened.has(pageId)) return;
      page.__qchatReady = true;
      if (typeof options.onReady === "function") options.onReady.call(page);
      notifyPageLifetimes(pageId, "show");
      perfAdd(route, "render", navigationStart - perfOrigin, Date.now() - navigationStart);
      routeEvent("appRouteDone", route, query, page);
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

  globalThis.__qchatOpenPage = function (route, query, pageId, config) {
    return openPage(route, query, pageId, undefined, config);
  };

  // One primitive for every navigation API. The host allocates the page id and
  // loads the page module before calling this; the engine owns lifecycle and the
  // stack, and reports each change as a page.* message.
  globalThis.__qchatNavigate = function (kind, route, query, pageId, config) {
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
  };

  globalThis.__qchatBack = function (delta) {
    var count = Math.max(1, Number(delta) || 1);
    if (stack.length <= 1) return { ok: false, code: "NAVIGATION_STACK_LIMIT" };
    for (var step = 0; step < count && stack.length > 1; step += 1) {
      unload(stack.pop());
    }
    var top = stack[stack.length - 1];
    if (!top) return { ok: false, code: "NAVIGATION_STACK_LIMIT" };
    if (typeof pageOptions(top).onShow === "function") pageOptions(top).onShow.call(top);
    post("page.show", { pageId: top.pageId, route: top.route, data: clone(top.data) });
    return { ok: true, pageId: top.pageId };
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

  globalThis.__qchatAppLaunch = function (options) {
    var value = options && typeof options === "object" ? options : {};
    launchOptions = {
      path: typeof value.path === "string" ? value.path : "",
      query: value.query && typeof value.query === "object" ? clone(value.query) : {},
      scene: typeof value.scene === "number" ? value.scene : 1001
    };
    if (app && typeof app.onLaunch === "function") app.onLaunch.call(app, value);
    if (app && typeof app.onShow === "function") app.onShow.call(app, value);
    callAppListeners("show", [value]);
    return { ok: true };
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
  function subscribe(list, callback) {
    if (typeof callback === "function" && list.indexOf(callback) === -1) list.push(callback);
  }
  function unsubscribe(list, callback) {
    if (callback === undefined) {
      list.length = 0;
      return;
    }
    var index = list.indexOf(callback);
    if (index !== -1) list.splice(index, 1);
  }
  function notify(list, args) {
    var current = list.slice();
    for (var index = 0; index < current.length; index += 1) {
      try { current[index].apply(null, args || []); } catch (error) { /* one listener cannot stop the rest */ }
    }
  }
  function routeEvent(name, route, query, page) {
    var detail = { path: route, route: route, query: clone(query || {}) };
    if (page) detail.pageId = page.pageId;
    notify(routeListeners[name], [detail]);
  }
  globalThis.__qchatClearTimers = function () {
    timers.forEach(function (id) { nativeClearTimeout(id); nativeClearInterval(id); });
    timers.clear();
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

  // The platform pushes every connectivity change; a page that never subscribed
  // pays nothing beyond this function call. Each listener gets a fresh object so
  // one listener cannot mutate what another receives.
  globalThis.__qchatNetworkStatusChange = function (json) {
    var event = typeof json === "string" ? JSON.parse(String(json)) : json;
    if (!event || typeof event !== "object") return { ok: false, code: "BRIDGE_INVALID_MESSAGE" };
    var isConnected = event.isConnected === true;
    var networkType = typeof event.networkType === "string" && event.networkType.length > 0
      ? event.networkType
      : "unknown";
    var current = networkStatusListeners.slice();
    for (var index = 0; index < current.length; index += 1) {
      try {
        current[index]({ isConnected: isConnected, networkType: networkType });
      } catch (error) {
        // One listener must not stop the rest or the host call.
      }
    }
    return { ok: true };
  };

  // The host reports the on-screen keyboard height as Flutter lays it out. A
  // value already reported is not re-emitted, and a page that never subscribed
  // pays nothing beyond this function call.
  globalThis.__qchatKeyboardHeightChange = function (json) {
    var event = typeof json === "string" ? JSON.parse(String(json)) : json;
    var height = typeof event === "number" ? event : event && typeof event.height === "number" ? event.height : NaN;
    if (!isFinite(height) || height < 0) return { ok: false, code: "BRIDGE_INVALID_MESSAGE" };
    var current = keyboardHeightListeners.slice();
    for (var index = 0; index < current.length; index += 1) {
      try {
        current[index]({ height: height });
      } catch (error) {
        // One listener must not stop the rest or the host call.
      }
    }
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

  // Some WeChat APIs have a synchronous twin but are still documented with a
  // callback/Promise form. Reading the sync value and delivering it in a
  // microtask behaves the same for page code and keeps working on the device
  // engine, where the asynchronous bridge does not implement these calls.
  // An API the host cannot provide still has to settle: the fail/complete
  // callbacks run on a microtask and the returned Promise rejects with the
  // WeChat error object, never a synchronous throw and never a fake success.
  function unsupportedCall(message) {
    return function (options) {
      var opts = options && typeof options === "object" ? options : {};
      var error = { code: "API_UNSUPPORTED", message: message };
      var promise = observe(Promise.reject(error));
      if (typeof opts.fail === "function") microtask(function () { opts.fail(error); });
      if (typeof opts.complete === "function") microtask(function () { opts.complete(error); });
      return promise;
    };
  }
  function asyncFromSync(syncMethod, params, options) {    var opts = options && typeof options === "object" ? options : {};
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

  // WeChat takes #RRGGBB or #RRGGBBAA for its chrome colours. A named colour
  // ("white") is not accepted by the real API either, so it is rejected here
  // rather than silently sent to the host.
  function colorString(value, name) {
    if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value)) {
      throw { code: "API_INVALID_ARGUMENT", message: name + " must be a #RRGGBB or #RRGGBBAA colour." };
    }
    return value;
  }

  function storageKey(options) {
    return requiredString(options, "key");
  }

  // wx.batchSetStorageSync takes [{ key, value }], while the single-key
  // wx.setStorageSync calls its payload data. The pair is validated here so a
  // bad entry rejects before the host is asked to persist anything.
  function storageKvList(value) {
    if (!Array.isArray(value)) {
      throw { code: "API_INVALID_ARGUMENT", message: "kvList must be an array of { key, value }." };
    }
    var list = [];
    for (var index = 0; index < value.length; index += 1) {
      var item = value[index];
      if (!item || typeof item !== "object") {
        throw { code: "API_INVALID_ARGUMENT", message: "kvList[" + index + "] must be an object." };
      }
      if (typeof item.key !== "string" || item.key.length === 0) {
        throw { code: "API_INVALID_ARGUMENT", message: "kvList[" + index + "].key must be a non-empty string." };
      }
      list.push({ key: item.key, value: clone(item.value) });
    }
    return list;
  }

  function storageKeyList(value) {
    if (!Array.isArray(value)) {
      throw { code: "API_INVALID_ARGUMENT", message: "keyList must be an array of keys." };
    }
    var keys = [];
    for (var index = 0; index < value.length; index += 1) {
      var key = value[index];
      if (typeof key !== "string" || key.length === 0) {
        throw { code: "API_INVALID_ARGUMENT", message: "keyList[" + index + "] must be a non-empty string." };
      }
      keys.push(key);
    }
    return keys;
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
    return params;
  }

  var wx = {};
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

  // Route listeners. Every navigation step the SDK performs is observable, so a
  // framework plugin can measure a route without wrapping navigateTo.
  wx.onBeforePageLoad = function (callback) { subscribe(routeListeners.beforePageLoad, callback); };
  wx.offBeforePageLoad = function (callback) { unsubscribe(routeListeners.beforePageLoad, callback); };
  wx.onAfterPageLoad = function (callback) { subscribe(routeListeners.afterPageLoad, callback); };
  wx.offAfterPageLoad = function (callback) { unsubscribe(routeListeners.afterPageLoad, callback); };
  wx.onBeforePageUnload = function (callback) { subscribe(routeListeners.beforePageUnload, callback); };
  wx.offBeforePageUnload = function (callback) { unsubscribe(routeListeners.beforePageUnload, callback); };
  wx.onAfterPageUnload = function (callback) { subscribe(routeListeners.afterPageUnload, callback); };
  wx.offAfterPageUnload = function (callback) { unsubscribe(routeListeners.afterPageUnload, callback); };
  wx.onBeforeAppRoute = function (callback) { subscribe(routeListeners.beforeAppRoute, callback); };
  wx.offBeforeAppRoute = function (callback) { unsubscribe(routeListeners.beforeAppRoute, callback); };
  wx.onAppRoute = function (callback) { subscribe(routeListeners.appRoute, callback); };
  wx.offAppRoute = function (callback) { unsubscribe(routeListeners.appRoute, callback); };
  wx.onAppRouteDone = function (callback) { subscribe(routeListeners.appRouteDone, callback); };
  wx.offAppRouteDone = function (callback) { unsubscribe(routeListeners.appRouteDone, callback); };

  // A subpackage that fails to download never loads its page; the host reports
  // the failure and the listener sees the same 4-field event object.
  wx.onLazyLoadError = function (callback) { subscribe(lazyLoadListeners, callback); };
  wx.offLazyLoadError = function (callback) { unsubscribe(lazyLoadListeners, callback); };

  // Background audio interruption is driven by the host audio session.
  wx.onAudioInterruptionBegin = function (callback) { subscribe(audioInterruptionListeners.begin, callback); };
  wx.offAudioInterruptionBegin = function (callback) { unsubscribe(audioInterruptionListeners.begin, callback); };
  wx.onAudioInterruptionEnd = function (callback) { subscribe(audioInterruptionListeners.end, callback); };
  wx.offAudioInterruptionEnd = function (callback) { unsubscribe(audioInterruptionListeners.end, callback); };

  // The API category changes when the host enters a plugin/special scene. The
  // runtime keeps the value and tells the listeners the same event object.
  wx.getApiCategory = function () { return apiCategory; };
  wx.onApiCategoryChange = function (callback) { subscribe(apiCategoryListeners, callback); };
  wx.offApiCategoryChange = function (callback) { unsubscribe(apiCategoryListeners, callback); };
  globalThis.__qchatLazyLoadError = function (event) {
    var value = event && typeof event === "object" ? clone(event) : {};
    notify(lazyLoadListeners, [value]);
    return { ok: true };
  };
  globalThis.__qchatAudioInterruption = function (phase) {
    if (phase === "begin") notify(audioInterruptionListeners.begin, [{}]);
    else notify(audioInterruptionListeners.end, [{}]);
    return { ok: true };
  };
  globalThis.__qchatApiCategory = function (value) {
    var next = String(value === undefined || value === null ? "" : value);
    if (next.length === 0 || next === apiCategory) return { ok: true, apiCategory: apiCategory };
    apiCategory = next;
    notify(apiCategoryListeners, [{ apiCategory: next }]);
    return { ok: true, apiCategory: apiCategory };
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
  // QChat hosts the Mini App as one full-screen session, so exiting is a host
  // action: the page settles its callbacks first, then the session closes.
  wx.exitMiniProgram = function (options) {
    return asyncCall("wx.exitMiniProgram", {}, options);
  };
  // Restart replaces the whole session: the host tears the engine down and
  // starts a fresh one at the requested page, like App.onLaunch again.
  wx.restartMiniProgram = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.restartMiniProgram", { path: requiredString(opts, "path") }, opts);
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
  wx.batchSetStorage = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.batchSetStorage", { kvList: storageKvList(opts.kvList) }, opts);
  };
  wx.batchSetStorageSync = function (kvList) {
    return syncCall("wx.batchSetStorageSync", { kvList: storageKvList(kvList) });
  };
  wx.batchGetStorage = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.batchGetStorage", { keyList: storageKeyList(opts.keyList) }, opts);
  };
  wx.batchGetStorageSync = function (keyList) {
    return syncCall("wx.batchGetStorageSync", { keyList: storageKeyList(keyList) });
  };

  wx.request = function (options) {
    return asyncCall("wx.request", pickRequest(options), options);
  };

  wx.showToast = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.showToast", { title: requiredString(opts, "title"), icon: opts.icon, duration: opts.duration }, opts);
  };
  wx.showModal = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {};
    if (opts.title !== undefined) params.title = opts.title;
    if (opts.content !== undefined) params.content = opts.content;
    if (opts.showCancel !== undefined) params.showCancel = opts.showCancel;
    if (opts.confirmText !== undefined) params.confirmText = opts.confirmText;
    if (opts.cancelText !== undefined) params.cancelText = opts.cancelText;
    if (opts.editable !== undefined) params.editable = opts.editable;
    if (opts.placeholderText !== undefined) params.placeholderText = opts.placeholderText;
    return asyncCall("wx.showModal", params, opts);
  };
  wx.showLoading = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.showLoading", { title: requiredString(opts, "title"), mask: opts.mask }, opts);
  };
  wx.hideLoading = function (options) {
    return asyncCall("wx.hideLoading", {}, options);
  };

  wx.setNavigationBarColor = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = {
      frontColor: colorString(opts.frontColor, "frontColor"),
      backgroundColor: colorString(opts.backgroundColor, "backgroundColor"),
    };
    if (opts.animation !== undefined) params.animation = clone(opts.animation);
    return asyncCall("wx.setNavigationBarColor", params, opts);
  };
  wx.setNavigationBarTitle = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    if (typeof opts.title !== "string" || opts.title.length > 256) {
      throw { code: "API_INVALID_ARGUMENT", message: "title must be a string of at most 256 characters." };
    }
    return asyncCall("wx.setNavigationBarTitle", { title: opts.title }, opts);
  };
  wx.showNavigationBarLoading = function (options) {
    return asyncCall("wx.showNavigationBarLoading", {}, options);
  };
  wx.hideNavigationBarLoading = function (options) {
    return asyncCall("wx.hideNavigationBarLoading", {}, options);
  };
  wx.setBackgroundColor = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = { backgroundColor: colorString(opts.backgroundColor, "backgroundColor") };
    if (opts.backgroundColorTop !== undefined) {
      params.backgroundColorTop = colorString(opts.backgroundColorTop, "backgroundColorTop");
    }
    if (opts.backgroundColorBottom !== undefined) {
      params.backgroundColorBottom = colorString(opts.backgroundColorBottom, "backgroundColorBottom");
    }
    return asyncCall("wx.setBackgroundColor", params, opts);
  };
  wx.setBackgroundTextStyle = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    if (opts.textStyle !== "dark" && opts.textStyle !== "light") {
      throw { code: "API_INVALID_ARGUMENT", message: "textStyle must be dark or light." };
    }
    return asyncCall("wx.setBackgroundTextStyle", { textStyle: opts.textStyle }, opts);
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
  // A package may declare a tabBar, but the QChat host draws one page in one
  // WebView and has no tab strip. These calls fail with a real error instead of
  // pretending a badge or an item changed something on screen.
  var noTabBar = function () {
    return unsupportedCall("The QChat host draws no tab bar; tabBar APIs are not available.");
  };
  wx.showTabBar = noTabBar();
  wx.hideTabBar = noTabBar();
  wx.showTabBarRedDot = noTabBar();
  wx.hideTabBarRedDot = noTabBar();
  wx.setTabBarItem = noTabBar();
  wx.setTabBarBadge = noTabBar();
  wx.removeTabBarBadge = noTabBar();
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
  wx.vibrateShort = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.vibrateShort", { type: opts.type }, opts);
  };
  wx.vibrateLong = function (options) {
    return asyncCall("wx.vibrateLong", {}, options);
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
  wx.connectSocket = function (options) {
    return socketCall(options);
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
  function canvasBridge(target) {
    var queue = [];
    var gradientSeq = 0;
    var fontSize = 10;
    var scheduled = false;
    function push(action) { queue.push(action); }
    function flush() {
      var actions = queue.splice(0, queue.length);
      if (actions.length === 0) return Promise.resolve({});
      return asyncCall("qchat.canvas", { target: target, actions: actions });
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
    return {
      push: push,
      schedule: schedule,
      flush: flush,
      set: set,
      call: call,
      gradient: gradient,
      fontSize: function () { return fontSize; },
      drain: function (clearFirst) {
        var actions = queue.splice(0, queue.length);
        if (clearFirst) actions.unshift({ op: "clear" });
        return actions;
      }
    };
  }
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
    context.putImageData = function () {
      throw { code: "API_UNSUPPORTED", message: "putImageData is not available across the view bridge." };
    };
    return context;
  }
  function canvasNode(target, result) {
    var bridge = canvasBridge(target);
    var localWidth = Number(result.nodeWidth) || Number(result.width) || 0;
    var localHeight = Number(result.nodeHeight) || Number(result.height) || 0;
    var node = {
      __qchatTarget: target,
      __qchatFlush: function () { return bridge.flush(); },
      getContext: function (type) {
        if (type !== "2d") throw { code: "API_UNSUPPORTED", message: "Only the 2d canvas context is supported." };
        return canvasContext2d(bridge);
      },
      createImage: function () {
        throw { code: "API_UNSUPPORTED", message: "canvas.createImage is not available in this runtime." };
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
  function queryResult(item, fields) {
    if (!item || typeof item !== "object") return item;
    var result = {};
    for (var key in item) if (Object.prototype.hasOwnProperty.call(item, key)) result[key] = item[key];
    if (fields && fields.node === true && (result.tag === "canvas" || result.tag === "wx-canvas")) {
      result.node = canvasNode(result.id || result.canvasId || "", result);
    }
    return result;
  }
  wx.getWindowInfo = function () {
    return syncCall("wx.getWindowInfo", {});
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
      return this.fields({ node: true }, callback);
    };
    query.in = function () { return query; };
    query.select = function (selector) { return new NodesRef(selector, false); };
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
              entry.push(queryResult(items[itemIndex], list[replyIndex].__qchatFields));
            }
          } else {
            entry = items.length > 0 ? queryResult(items[0], list[replyIndex].__qchatFields) : null;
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
      "rotate", "scale", "setTransform", "drawImage"];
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
    var promise = flush.then(function () {
      return asyncCall("qchat.canvas", { target: target, export: params });
    }).then(function (reply) {
      return { tempFilePath: reply && reply.dataUrl ? reply.dataUrl : "" };
    });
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

  // Registered in the API registry so a package can discover them, but the
  // runtime version has no audio surface (ADR 015). It fails loudly instead of
  // returning a half-working object.
  wx.createInnerAudioContext = function () {
    throw { code: "API_UNSUPPORTED", message: "wx.createInnerAudioContext is not available in this runtime version." };
  };

  // ------------------------------------------------------ file manager ----
  // WeChat's FileSystemManager. The tree lives inside the engine for the
  // session and the device host mirrors every mutation to the app's private
  // file store, so a reload sees the same files. Only paths under the user-data
  // root are writable; a host without a file store keeps the session copy and
  // never reports a file it does not have.
  var fsEntries = null;
  var fsManager = null;

  function fsUserRoot() {
    var root = wx.env && wx.env.USER_DATA_PATH;
    return typeof root === "string" && root.length > 0 ? root : "qchat://usr";
  }
  function fsError(path, code, reason) {
    var text = reason + (path ? ", " + path : "");
    return { code: code, errMsg: text, message: text };
  }
  function fsNormalize(raw) {
    if (typeof raw !== "string" || raw.length === 0) {
      throw fsError("", "EINVAL", "path must be a non-empty string");
    }
    var text = raw;
    var roots = [fsUserRoot(), "wxfile://usr", "qchat://usr"];
    for (var index = 0; index < roots.length; index += 1) {
      var root = roots[index];
      if (text === root) { text = "/"; break; }
      if (text.indexOf(root + "/") === 0) { text = text.slice(root.length); break; }
    }
    if (text.charAt(0) !== "/") {
      throw fsError(raw, "EINVAL", "path must be absolute");
    }
    var parts = text.split("/");
    var out = [];
    for (var part = 0; part < parts.length; part += 1) {
      var item = parts[part];
      if (!item || item === ".") continue;
      if (item === "..") {
        if (out.length === 0) throw fsError(raw, "EINVAL", "path escapes the sandbox");
        out.pop();
        continue;
      }
      out.push(item);
    }
    return "/" + out.join("/");
  }
  function fsParent(path) {
    if (path === "/") return "";
    var cut = path.lastIndexOf("/");
    return cut <= 0 ? "/" : path.slice(0, cut);
  }
  function fsName(path) {
    if (path === "/") return "/";
    return path.slice(path.lastIndexOf("/") + 1);
  }
  function fsLoad() {
    if (fsEntries) return fsEntries;
    var snapshot = {};
    try {
      var loaded = syncCall("qchat.fs.load", {});
      if (loaded && typeof loaded === "object" && !Array.isArray(loaded)) snapshot = loaded;
    } catch (error) {
      snapshot = {};
    }
    fsEntries = {};
    for (var key in snapshot) {
      if (!Object.prototype.hasOwnProperty.call(snapshot, key)) continue;
      var entry = snapshot[key];
      if (!entry || typeof entry !== "object") continue;
      if (entry.type === "dir") {
        fsEntries[key] = { type: "dir", mtime: Number(entry.mtime) || 0, atime: Number(entry.atime) || 0 };
      } else if (entry.type === "file" && typeof entry.data === "string") {
        fsEntries[key] = {
          type: "file",
          data: entry.data,
          size: typeof entry.size === "number" ? entry.size : base64Decode(entry.data).length,
          mtime: Number(entry.mtime) || 0,
          atime: Number(entry.atime) || 0
        };
      }
    }
    if (!fsEntries["/"]) fsEntries["/"] = { type: "dir", mtime: Date.now(), atime: Date.now() };
    return fsEntries;
  }
  function fsCommit(ops) {
    if (!ops || ops.length === 0) return;
    try {
      syncCall("qchat.fs.save", { ops: ops });
    } catch (error) {
      // The host has no persistent file store; the session tree still changed.
    }
  }
  function fsEntry(path) {
    return fsLoad()[path] || null;
  }
  function fsRequire(path, op) {
    var entry = fsEntry(path);
    if (!entry) throw fsError(path, "ENOENT", op + ":fail no such file or directory");
    return entry;
  }
  function fsIsDescendant(path, parent) {
    return parent === "/" ? path !== "/" : path.indexOf(parent + "/") === 0;
  }
  function fsChildren(path) {
    var entries = fsLoad();
    var names = [];
    for (var key in entries) {
      if (!Object.prototype.hasOwnProperty.call(entries, key)) continue;
      if (key !== "/" && fsParent(key) === path) names.push(fsName(key));
    }
    names.sort();
    return names;
  }
  function fsRemoveTree(path) {
    var entries = fsLoad();
    for (var key in entries) {
      if (!Object.prototype.hasOwnProperty.call(entries, key)) continue;
      if (key === path || fsIsDescendant(key, path)) delete entries[key];
    }
  }
  function fsEnsureParent(path, op) {
    var parent = fsParent(path);
    if (!parent) throw fsError(path, "EINVAL", op + ":fail cannot write the sandbox root");
    var entry = fsEntry(parent);
    if (!entry) throw fsError(path, "ENOENT", op + ":fail parent directory does not exist");
    if (entry.type !== "dir") throw fsError(path, "ENOTDIR", op + ":fail parent is not a directory");
  }
  function fsStringBytes(text, encoding) {
    var name = typeof encoding === "string" && encoding ? encoding.toLowerCase() : "utf8";
    if (name === "utf8" || name === "utf-8") return utf8Encode(text);
    if (name === "base64") return base64Decode(text);
    if (name === "hex") {
      var hexBytes = [];
      var clean = String(text).replace(/[^0-9a-fA-F]/g, "");
      for (var index = 0; index + 1 < clean.length; index += 2) {
        hexBytes.push(parseInt(clean.slice(index, index + 2), 16));
      }
      return hexBytes;
    }
    if (name === "ascii" || name === "binary" || name === "latin1") {
      var out = [];
      for (var position = 0; position < text.length; position += 1) out.push(text.charCodeAt(position) & 255);
      return out;
    }
    if (name === "ucs2" || name === "ucs-2" || name === "utf16le" || name === "utf-16le") {
      var wide = [];
      for (var index2 = 0; index2 < text.length; index2 += 1) {
        var code = text.charCodeAt(index2);
        wide.push(code & 255, (code >> 8) & 255);
      }
      return wide;
    }
    return utf8Encode(text);
  }
  function fsBytesOf(data, encoding) {
    if (typeof data === "string") return fsStringBytes(data, encoding);
    if (typeof ArrayBuffer !== "undefined" && data instanceof ArrayBuffer) {
      return Array.prototype.slice.call(new Uint8Array(data));
    }
    if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView && ArrayBuffer.isView(data)) {
      return Array.prototype.slice.call(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    }
    if (data === undefined || data === null) return [];
    return fsStringBytes(String(data), encoding);
  }
  function fsEncodeBytes(bytes, encoding) {
    var name = typeof encoding === "string" && encoding ? encoding.toLowerCase() : "";
    if (name === "base64") return base64Encode(bytes);
    if (name === "hex") {
      var hex = "";
      for (var index = 0; index < bytes.length; index += 1) {
        hex += (bytes[index] < 16 ? "0" : "") + bytes[index].toString(16);
      }
      return hex;
    }
    if (name === "ascii" || name === "binary" || name === "latin1") return binaryString(bytes);
    if (name === "ucs2" || name === "ucs-2" || name === "utf16le" || name === "utf-16le") {
      var text = "";
      for (var index2 = 0; index2 + 1 < bytes.length; index2 += 2) {
        text += String.fromCharCode(bytes[index2] | (bytes[index2 + 1] << 8));
      }
      return text;
    }
    return utf8Decode(bytes);
  }
  function fsBuffer(bytes) {
    var buffer = new ArrayBuffer(bytes.length);
    var view = new Uint8Array(buffer);
    for (var index = 0; index < bytes.length; index += 1) view[index] = bytes[index];
    return buffer;
  }
  // getFileInfo's digest runs inside the engine, where no crypto module exists,
  // so md5 and sha1 are implemented here over the decoded bytes.
  function hashRotate(value, bits) {
    return ((value << bits) | (value >>> (32 - bits))) >>> 0;
  }
  function hashWord(hex, value) {
    var text = (value >>> 0).toString(16);
    while (text.length < 8) text = "0" + text;
    return hex + text;
  }
  function hashPad(bytes, bigEndian) {
    var message = bytes.slice();
    var low = (bytes.length * 8) >>> 0;
    var high = Math.floor(bytes.length / 536870912) >>> 0;
    message.push(0x80);
    while (message.length % 64 !== 56) message.push(0);
    if (bigEndian) {
      message.push((high >>> 24) & 255, (high >>> 16) & 255, (high >>> 8) & 255, high & 255);
      message.push((low >>> 24) & 255, (low >>> 16) & 255, (low >>> 8) & 255, low & 255);
    } else {
      message.push(low & 255, (low >>> 8) & 255, (low >>> 16) & 255, (low >>> 24) & 255);
      message.push(high & 255, (high >>> 8) & 255, (high >>> 16) & 255, (high >>> 24) & 255);
    }
    return message;
  }
  function hashMd5(bytes) {
    var shifts = [
      7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
      5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
      4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
      6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
    ];
    var table = [];
    for (var seed = 0; seed < 64; seed += 1) {
      table[seed] = Math.floor(Math.abs(Math.sin(seed + 1)) * 4294967296) >>> 0;
    }
    var message = hashPad(bytes, false);
    var a0 = 0x67452301;
    var b0 = 0xefcdab89;
    var c0 = 0x98badcfe;
    var d0 = 0x10325476;
    for (var offset = 0; offset < message.length; offset += 64) {
      var words = [];
      for (var word = 0; word < 16; word += 1) {
        var at = offset + word * 4;
        words[word] = (message[at] | (message[at + 1] << 8) | (message[at + 2] << 16) | (message[at + 3] << 24)) >>> 0;
      }
      var a = a0;
      var b = b0;
      var c = c0;
      var d = d0;
      for (var step = 0; step < 64; step += 1) {
        var mix;
        var pick;
        if (step < 16) {
          mix = (b & c) | (~b & d);
          pick = step;
        } else if (step < 32) {
          mix = (d & b) | (~d & c);
          pick = (5 * step + 1) % 16;
        } else if (step < 48) {
          mix = b ^ c ^ d;
          pick = (3 * step + 5) % 16;
        } else {
          mix = c ^ (b | ~d);
          pick = (7 * step) % 16;
        }
        var rotated = (a + mix + table[step] + words[pick]) >>> 0;
        a = d;
        d = c;
        c = b;
        b = (b + hashRotate(rotated, shifts[step])) >>> 0;
      }
      a0 = (a0 + a) >>> 0;
      b0 = (b0 + b) >>> 0;
      c0 = (c0 + c) >>> 0;
      d0 = (d0 + d) >>> 0;
    }
    var hex = "";
    var values = [a0, b0, c0, d0];
    for (var index = 0; index < 4; index += 1) {
      var value = values[index];
      hex = hashWord(hex, ((value & 255) << 24) | (((value >>> 8) & 255) << 16) | (((value >>> 16) & 255) << 8) | ((value >>> 24) & 255));
    }
    return hex;
  }
  function hashSha1(bytes) {
    var message = hashPad(bytes, true);
    var h0 = 0x67452301;
    var h1 = 0xefcdab89;
    var h2 = 0x98badcfe;
    var h3 = 0x10325476;
    var h4 = 0xc3d2e1f0;
    for (var offset = 0; offset < message.length; offset += 64) {
      var words = [];
      for (var word = 0; word < 16; word += 1) {
        var at = offset + word * 4;
        words[word] = ((message[at] << 24) | (message[at + 1] << 16) | (message[at + 2] << 8) | message[at + 3]) >>> 0;
      }
      for (var extend = 16; extend < 80; extend += 1) {
        words[extend] = hashRotate(words[extend - 3] ^ words[extend - 8] ^ words[extend - 14] ^ words[extend - 16], 1);
      }
      var a = h0;
      var b = h1;
      var c = h2;
      var d = h3;
      var e = h4;
      for (var step = 0; step < 80; step += 1) {
        var mix;
        var constant;
        if (step < 20) {
          mix = (b & c) | (~b & d);
          constant = 0x5a827999;
        } else if (step < 40) {
          mix = b ^ c ^ d;
          constant = 0x6ed9eba1;
        } else if (step < 60) {
          mix = (b & c) | (b & d) | (c & d);
          constant = 0x8f1bbcdc;
        } else {
          mix = b ^ c ^ d;
          constant = 0xca62c1d6;
        }
        var temp = (hashRotate(a, 5) + mix + e + constant + words[step]) >>> 0;
        e = d;
        d = c;
        c = hashRotate(b, 30);
        b = a;
        a = temp;
      }
      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
    }
    return hashWord(hashWord(hashWord(hashWord(hashWord("", h0), h1), h2), h3), h4);
  }
  function hashHex(bytes, algorithm) {
    return String(algorithm).toLowerCase() === "sha1" ? hashSha1(bytes) : hashMd5(bytes);
  }
  globalThis.Stats = function Stats(entry, path) {
    this.path = path;
    this.size = entry.type === "file" ? (entry.size || 0) : 0;
    this.mode = entry.type === "dir" ? 16877 : 33206;
    this.mtime = entry.mtime || 0;
    this.atime = entry.atime || 0;
    this.__type = entry.type;
  };
  globalThis.Stats.prototype.isFile = function () { return this.__type === "file"; };
  globalThis.Stats.prototype.isDirectory = function () { return this.__type === "dir"; };
  function fsStats(path) {
    return new globalThis.Stats(fsRequire(path, "stat"), path);
  }
  function fsAsync(options, run) {
    var opts = options && typeof options === "object" ? options : {};
    return observe(new Promise(function (resolve, reject) {
      microtask(function () {
        var value;
        try {
          value = run(opts);
        } catch (error) {
          if (typeof opts.fail === "function") opts.fail(error);
          if (typeof opts.complete === "function") opts.complete(error);
          reject(error);
          return;
        }
        if (typeof opts.success === "function") opts.success(value);
        if (typeof opts.complete === "function") opts.complete(value);
        resolve(value);
      });
    }));
  }

  // ------------------------------------------------- file descriptors ----
  // open() hands the page a string descriptor backed by this table. A record
  // tracks the path, the access mode and the cursor; every write rewrites the
  // file entry and persists it, exactly like the path-based APIs.
  var fsDescriptors = null;
  var fsFdSeq = 0;

  function fsDescriptorTable() {
    if (!fsDescriptors) fsDescriptors = Object.create(null);
    return fsDescriptors;
  }
  function fsDescriptor(fd, op) {
    var record = fsDescriptorTable()[String(fd)];
    if (!record) throw fsError("", "EBADF", op + ":fail invalid file descriptor");
    return record;
  }
  function fsStoreBytes(path, bytes) {
    var entry = {
      type: "file",
      data: base64Encode(bytes),
      size: bytes.length,
      mtime: Date.now(),
      atime: Date.now()
    };
    fsLoad()[path] = entry;
    fsCommit([{ op: "set", path: path, entry: entry }]);
    return entry;
  }
  function fsFileBytes(path, op) {
    var entry = fsRequire(path, op);
    if (entry.type !== "file") throw fsError(path, "EISDIR", op + ":fail is a directory");
    entry.atime = Date.now();
    return base64Decode(entry.data);
  }
  // Saved files live in the sandbox's /saved directory, which is what
  // getSavedFileList enumerates. saveFile moves the temp file there (WeChat
  // removes tempFilePath on success), and removeSavedFile only deletes a file
  // under that directory so it can never remove an arbitrary page file.
  var fsSavedSeq = 0;
  function fsFullPath(normalized) {
    return normalized === "/" ? fsUserRoot() : fsUserRoot() + normalized;
  }
  function fsEnsureSavedDir() {
    var existing = fsEntry("/saved");
    if (existing) {
      if (existing.type !== "dir") throw fsError("/saved", "ENOTDIR", "saveFile:fail saved path is not a directory");
      return;
    }
    var created = { type: "dir", mtime: Date.now(), atime: Date.now() };
    fsLoad()["/saved"] = created;
    fsCommit([{ op: "set", path: "/saved", entry: created }]);
  }
  function fsSaveFile(tempFilePath, filePath) {
    var from = fsNormalize(tempFilePath);
    var source = fsRequire(from, "saveFile");
    if (source.type !== "file") throw fsError(tempFilePath, "EISDIR", "saveFile:fail is a directory");
    var to;
    if (typeof filePath === "string" && filePath.length > 0) {
      to = fsNormalize(filePath);
      fsEnsureParent(to, "saveFile");
    } else {
      fsEnsureSavedDir();
      fsSavedSeq += 1;
      var extension = "";
      var name = fsName(from);
      var dot = name.lastIndexOf(".");
      if (dot > 0) extension = name.slice(dot);
      to = "/saved/saved_" + Date.now() + "_" + fsSavedSeq + extension;
    }
    var target = fsEntry(to);
    if (target && target.type === "dir") throw fsError(filePath || to, "EISDIR", "saveFile:fail destination is a directory");
    var copy = {
      type: "file",
      data: source.data,
      size: source.size || 0,
      mtime: Date.now(),
      atime: Date.now()
    };
    fsLoad()[to] = copy;
    var ops = [{ op: "set", path: to, entry: copy }];
    if (to !== from) {
      delete fsLoad()[from];
      ops.push({ op: "remove", path: from });
    }
    fsCommit(ops);
    return fsFullPath(to);
  }
  function fsSavedFileList() {
    if (!fsEntry("/saved")) return [];
    var names = fsChildren("/saved");
    var files = [];
    for (var index = 0; index < names.length; index += 1) {
      var path = "/saved/" + names[index];
      var entry = fsEntry(path);
      if (!entry || entry.type !== "file") continue;
      files.push({ filePath: fsFullPath(path), createTime: entry.mtime || 0, size: entry.size || 0 });
    }
    return files;
  }
  function fsSavedFile(path, op) {
    var normalized = fsNormalize(path);
    if (normalized !== "/saved" && !fsIsDescendant(normalized, "/saved")) {
      throw fsError(path, "EINVAL", op + ":fail not a saved file");
    }
    var entry = fsRequire(normalized, op);
    if (entry.type !== "file") throw fsError(path, "EISDIR", op + ":fail is a directory");
    return { path: normalized, entry: entry };
  }
  function fsRemoveSavedFile(path) {
    var record = fsSavedFile(path, "removeSavedFile");
    delete fsLoad()[record.path];
    fsCommit([{ op: "remove", path: record.path }]);
  }
  function fsFileInfo(path, digestAlgorithm) {
    var normalized = fsNormalize(path);
    var entry = fsRequire(normalized, "getFileInfo");
    if (entry.type !== "file") throw fsError(path, "EISDIR", "getFileInfo:fail is a directory");
    var algorithm = typeof digestAlgorithm === "string" && digestAlgorithm ? digestAlgorithm.toLowerCase() : "md5";
    if (algorithm !== "md5" && algorithm !== "sha1") {
      throw fsError(path, "EINVAL", "getFileInfo:fail unsupported digestAlgorithm");
    }
    var bytes = base64Decode(entry.data);
    return { size: entry.size || bytes.length, digest: hashHex(bytes, algorithm) };
  }
  function fsOpenFile(path, flag) {
    var normalized = fsNormalize(path);
    var mode = typeof flag === "string" && flag ? flag : "r";
    var base = mode.charAt(0);
    var plus = mode.indexOf("+") !== -1;
    var exclusive = mode.indexOf("x") !== -1;
    var existing = fsEntry(normalized);
    if (exclusive && existing) throw fsError(path, "EEXIST", "open:fail file already exists");
    var position = 0;
    var append = false;
    if (base === "r") {
      if (!existing) throw fsError(path, "ENOENT", "open:fail no such file or directory");
      if (existing.type !== "file") throw fsError(path, "EISDIR", "open:fail is a directory");
    } else if (base === "w") {
      fsEnsureParent(normalized, "open");
      if (existing && existing.type === "dir") throw fsError(path, "EISDIR", "open:fail is a directory");
      fsStoreBytes(normalized, []);
    } else if (base === "a") {
      fsEnsureParent(normalized, "open");
      if (existing && existing.type === "dir") throw fsError(path, "EISDIR", "open:fail is a directory");
      var seeded = existing ? base64Decode(existing.data) : [];
      position = seeded.length;
      append = true;
      if (!existing) fsStoreBytes(normalized, seeded);
    } else {
      throw fsError(path, "EINVAL", "open:fail unsupported flag");
    }
    fsFdSeq += 1;
    var descriptor = "fd" + fsFdSeq;
    fsDescriptorTable()[descriptor] = {
      path: normalized,
      flag: mode,
      readable: base === "r" || plus,
      writable: base !== "r" || plus,
      append: append,
      position: position
    };
    return descriptor;
  }
  function fsCloseDescriptor(fd) {
    fsDescriptor(fd, "close");
    delete fsDescriptorTable()[String(fd)];
  }
  function fsReadDescriptor(fd, arrayBuffer, offset, length, position) {
    var record = fsDescriptor(fd, "read");
    if (!record.readable) throw fsError(record.path, "EACCES", "read:fail descriptor is not readable");
    if (typeof ArrayBuffer === "undefined" || !(arrayBuffer instanceof ArrayBuffer)) {
      throw fsError(record.path, "EINVAL", "read:fail arrayBuffer is required");
    }
    var bytes = fsFileBytes(record.path, "read");
    var start = typeof position === "number" && position >= 0 ? Math.floor(position) : record.position;
    var available = Math.max(0, bytes.length - start);
    var requested = typeof length === "number" && length >= 0 ? Math.floor(length) : available;
    var view = new Uint8Array(arrayBuffer);
    var into = typeof offset === "number" && offset >= 0 ? Math.floor(offset) : 0;
    var count = Math.min(requested, available, Math.max(0, view.length - into));
    for (var index = 0; index < count; index += 1) view[into + index] = bytes[start + index];
    if (typeof position !== "number") record.position = start + count;
    return { bytesRead: count, arrayBuffer: arrayBuffer };
  }
  function fsWriteDescriptor(fd, data, offset, length, position) {
    var record = fsDescriptor(fd, "write");
    if (!record.writable) throw fsError(record.path, "EACCES", "write:fail descriptor is not writable");
    var incoming = fsBytesOf(data);
    var start = typeof offset === "number" && offset >= 0 ? Math.floor(offset) : 0;
    var requested = typeof length === "number" && length >= 0 ? Math.floor(length) : incoming.length - start;
    var chunk = incoming.slice(start, Math.max(start, start + requested));
    var bytes = fsFileBytes(record.path, "write");
    var at = record.append
      ? bytes.length
      : (typeof position === "number" && position >= 0 ? Math.floor(position) : record.position);
    while (bytes.length < at) bytes.push(0);
    for (var index = 0; index < chunk.length; index += 1) bytes[at + index] = chunk[index];
    fsStoreBytes(record.path, bytes);
    if (record.append || typeof position !== "number") record.position = at + chunk.length;
    return { bytesWritten: chunk.length };
  }
  function fsFstatDescriptor(fd) {
    var record = fsDescriptor(fd, "fstat");
    return fsStats(record.path);
  }
  function fsFtruncateDescriptor(fd, length) {
    var record = fsDescriptor(fd, "ftruncate");
    if (!record.writable) throw fsError(record.path, "EACCES", "ftruncate:fail descriptor is not writable");
    var bytes = fsFileBytes(record.path, "ftruncate");
    var target = typeof length === "number" && length >= 0 ? Math.floor(length) : 0;
    if (target < bytes.length) bytes = bytes.slice(0, target);
    else while (bytes.length < target) bytes.push(0);
    fsStoreBytes(record.path, bytes);
    if (record.position > target) record.position = target;
  }

  function createFileSystemManager() {
    if (fsManager) return fsManager;

    function readFile(path, encoding, position, length) {
      var normalized = fsNormalize(path);
      var entry = fsRequire(normalized, "readFile");
      if (entry.type !== "file") throw fsError(path, "EISDIR", "readFile:fail is a directory");
      entry.atime = Date.now();
      var bytes = base64Decode(entry.data);
      var start = typeof position === "number" && position > 0 ? Math.floor(position) : 0;
      var count = typeof length === "number" && length >= 0 ? Math.floor(length) : bytes.length;
      bytes = bytes.slice(start, start + count);
      return encoding ? fsEncodeBytes(bytes, encoding) : fsBuffer(bytes);
    }
    function writeFile(path, data, encoding) {
      var normalized = fsNormalize(path);
      fsEnsureParent(normalized, "writeFile");
      var existing = fsEntry(normalized);
      if (existing && existing.type === "dir") throw fsError(path, "EISDIR", "writeFile:fail is a directory");
      var bytes = fsBytesOf(data, encoding);
      var entry = {
        type: "file",
        data: base64Encode(bytes),
        size: bytes.length,
        mtime: Date.now(),
        atime: Date.now()
      };
      fsLoad()[normalized] = entry;
      fsCommit([{ op: "set", path: normalized, entry: entry }]);
    }
    function appendFile(path, data, encoding) {
      var normalized = fsNormalize(path);
      fsEnsureParent(normalized, "appendFile");
      var existing = fsEntry(normalized);
      if (existing && existing.type === "dir") throw fsError(path, "EISDIR", "appendFile:fail is a directory");
      var before = existing ? base64Decode(existing.data) : [];
      var bytes = before.concat(fsBytesOf(data, encoding));
      var entry = {
        type: "file",
        data: base64Encode(bytes),
        size: bytes.length,
        mtime: Date.now(),
        atime: Date.now()
      };
      fsLoad()[normalized] = entry;
      fsCommit([{ op: "set", path: normalized, entry: entry }]);
    }
    function truncateFile(path, length) {
      var normalized = fsNormalize(path);
      var entry = fsRequire(normalized, "truncate");
      if (entry.type !== "file") throw fsError(path, "EISDIR", "truncate:fail is a directory");
      var bytes = base64Decode(entry.data);
      var target = typeof length === "number" && length >= 0 ? Math.floor(length) : 0;
      if (target < bytes.length) bytes = bytes.slice(0, target);
      else while (bytes.length < target) bytes.push(0);
      var next = {
        type: "file",
        data: base64Encode(bytes),
        size: bytes.length,
        mtime: Date.now(),
        atime: entry.atime
      };
      fsLoad()[normalized] = next;
      fsCommit([{ op: "set", path: normalized, entry: next }]);
    }
    function mkdir(path, recursive) {
      var normalized = fsNormalize(path);
      if (normalized === "/") {
        if (recursive) return;
        throw fsError(path, "EEXIST", "mkdir:fail file already exists");
      }
      var existing = fsEntry(normalized);
      if (existing) {
        if (existing.type === "dir" && recursive) return;
        throw fsError(path, "EEXIST", "mkdir:fail file already exists");
      }
      if (recursive) {
        var parts = normalized.split("/");
        var walk = "";
        for (var index = 1; index < parts.length; index += 1) {
          walk += "/" + parts[index];
          var node = fsEntry(walk);
          if (!node) {
            var created = { type: "dir", mtime: Date.now(), atime: Date.now() };
            fsLoad()[walk] = created;
            fsCommit([{ op: "set", path: walk, entry: created }]);
          } else if (node.type !== "dir") {
            throw fsError(path, "ENOTDIR", "mkdir:fail a parent is not a directory");
          }
        }
        return;
      }
      fsEnsureParent(normalized, "mkdir");
      var dir = { type: "dir", mtime: Date.now(), atime: Date.now() };
      fsLoad()[normalized] = dir;
      fsCommit([{ op: "set", path: normalized, entry: dir }]);
    }
    function unlink(path) {
      var normalized = fsNormalize(path);
      var entry = fsRequire(normalized, "unlink");
      if (entry.type === "dir") throw fsError(path, "EISDIR", "unlink:fail is a directory");
      delete fsLoad()[normalized];
      fsCommit([{ op: "remove", path: normalized }]);
    }
    function rmdir(path, recursive) {
      var normalized = fsNormalize(path);
      if (normalized === "/") throw fsError(path, "EINVAL", "rmdir:fail cannot remove the sandbox root");
      var entry = fsRequire(normalized, "rmdir");
      if (entry.type !== "dir") throw fsError(path, "ENOTDIR", "rmdir:fail not a directory");
      if (!recursive && fsChildren(normalized).length > 0) {
        throw fsError(path, "ENOTEMPTY", "rmdir:fail directory not empty");
      }
      fsRemoveTree(normalized);
      fsCommit([{ op: "remove", path: normalized }]);
    }
    function readdir(path) {
      var normalized = fsNormalize(path);
      var entry = fsRequire(normalized, "readdir");
      if (entry.type !== "dir") throw fsError(path, "ENOTDIR", "readdir:fail not a directory");
      entry.atime = Date.now();
      return fsChildren(normalized);
    }
    function access(path) {
      fsRequire(fsNormalize(path), "access");
    }
    function statFile(path, recursive) {
      var normalized = fsNormalize(path);
      var entry = fsRequire(normalized, "stat");
      if (!recursive || entry.type !== "dir") return fsStats(normalized);
      var list = [fsStats(normalized)];
      var entries = fsLoad();
      for (var key in entries) {
        if (!Object.prototype.hasOwnProperty.call(entries, key)) continue;
        if (key !== normalized && fsIsDescendant(key, normalized)) list.push(fsStats(key));
      }
      return list;
    }
    function copyFile(srcPath, destPath) {
      var from = fsNormalize(srcPath);
      var to = fsNormalize(destPath);
      var entry = fsRequire(from, "copyFile");
      if (entry.type !== "file") throw fsError(srcPath, "EISDIR", "copyFile:fail is a directory");
      fsEnsureParent(to, "copyFile");
      var target = fsEntry(to);
      if (target && target.type === "dir") throw fsError(destPath, "EISDIR", "copyFile:fail is a directory");
      var copy = {
        type: "file",
        data: entry.data,
        size: entry.size || 0,
        mtime: Date.now(),
        atime: Date.now()
      };
      fsLoad()[to] = copy;
      fsCommit([{ op: "set", path: to, entry: copy }]);
    }
    function rename(oldPath, newPath) {
      var from = fsNormalize(oldPath);
      var to = fsNormalize(newPath);
      if (from === "/") throw fsError(oldPath, "EINVAL", "rename:fail cannot move the sandbox root");
      fsRequire(from, "rename");
      if (from === to) return;
      if (fsIsDescendant(to, from)) throw fsError(newPath, "EINVAL", "rename:fail cannot move a directory into itself");
      if (fsIsDescendant(from, to)) throw fsError(newPath, "EINVAL", "rename:fail cannot replace an ancestor directory");
      fsEnsureParent(to, "rename");
      var entries = fsLoad();
      var replacing = fsEntry(to);
      if (replacing) fsRemoveTree(to);
      var moving = [];
      for (var key in entries) {
        if (!Object.prototype.hasOwnProperty.call(entries, key)) continue;
        if (key === from || fsIsDescendant(key, from)) moving.push(key);
      }
      var moved = [];
      for (var index = 0; index < moving.length; index += 1) {
        moved.push({ to: to + moving[index].slice(from.length), entry: entries[moving[index]] });
      }
      for (var index2 = 0; index2 < moving.length; index2 += 1) delete entries[moving[index2]];
      var ops = [{ op: "remove", path: from }];
      if (replacing) ops.push({ op: "remove", path: to });
      for (var index3 = 0; index3 < moved.length; index3 += 1) {
        entries[moved[index3].to] = moved[index3].entry;
        ops.push({ op: "set", path: moved[index3].to, entry: moved[index3].entry });
      }
      fsCommit(ops);
    }

    var manager = {};
    manager.access = function (options) {
      return fsAsync(options, function (opts) { access(opts.path); });
    };
    manager.accessSync = function (path) { access(path); };
    manager.appendFile = function (options) {
      return fsAsync(options, function (opts) { appendFile(opts.filePath, opts.data, opts.encoding); });
    };
    manager.appendFileSync = function (path, data, encoding) { appendFile(path, data, encoding); };
    manager.copyFile = function (options) {
      return fsAsync(options, function (opts) { copyFile(opts.srcPath, opts.destPath); });
    };
    manager.copyFileSync = function (srcPath, destPath) { copyFile(srcPath, destPath); };
    manager.mkdir = function (options) {
      return fsAsync(options, function (opts) { mkdir(opts.dirPath, opts.recursive === true); });
    };
    manager.mkdirSync = function (dirPath, recursive) { mkdir(dirPath, recursive === true); };
    manager.readdir = function (options) {
      return fsAsync(options, function (opts) { return readdir(opts.dirPath); });
    };
    manager.readdirSync = function (dirPath) { return readdir(dirPath); };
    manager.readFile = function (options) {
      return fsAsync(options, function (opts) {
        return readFile(opts.filePath, opts.encoding, opts.position, opts.length);
      });
    };
    manager.readFileSync = function (filePath, encoding, position, length) {
      if (typeof encoding === "number") {
        length = position;
        position = encoding;
        encoding = undefined;
      }
      return readFile(filePath, encoding, position, length);
    };
    manager.rename = function (options) {
      return fsAsync(options, function (opts) { rename(opts.oldPath, opts.newPath); });
    };
    manager.renameSync = function (oldPath, newPath) { rename(oldPath, newPath); };
    manager.rmdir = function (options) {
      return fsAsync(options, function (opts) { rmdir(opts.dirPath, opts.recursive === true); });
    };
    manager.rmdirSync = function (dirPath, recursive) { rmdir(dirPath, recursive === true); };
    manager.stat = function (options) {
      return fsAsync(options, function (opts) { return statFile(opts.path, opts.recursive === true); });
    };
    manager.statSync = function (path, recursive) { return statFile(path, recursive === true); };
    manager.truncate = function (options) {
      return fsAsync(options, function (opts) { truncateFile(opts.filePath, opts.length); });
    };
    manager.truncateSync = function (filePath, length) { truncateFile(filePath, length); };
    manager.unlink = function (options) {
      return fsAsync(options, function (opts) { unlink(opts.filePath); });
    };
    manager.unlinkSync = function (filePath) { unlink(filePath); };
    manager.writeFile = function (options) {
      return fsAsync(options, function (opts) { writeFile(opts.filePath, opts.data, opts.encoding); });
    };
    manager.writeFileSync = function (filePath, data, encoding) { writeFile(filePath, data, encoding); };
    manager.open = function (options) {
      return fsAsync(options, function (opts) { return { fd: fsOpenFile(opts.filePath, opts.flag) }; });
    };
    manager.openSync = function (filePath, flag) { return fsOpenFile(filePath, flag); };
    manager.close = function (options) {
      return fsAsync(options, function (opts) { fsCloseDescriptor(opts.fd); return {}; });
    };
    manager.closeSync = function (fd) { fsCloseDescriptor(fd); };
    manager.read = function (options) {
      return fsAsync(options, function (opts) {
        return fsReadDescriptor(opts.fd, opts.arrayBuffer, opts.offset, opts.length, opts.position);
      });
    };
    manager.readSync = function (fd, arrayBuffer, offset, length, position) {
      return fsReadDescriptor(fd, arrayBuffer, offset, length, position);
    };
    manager.write = function (options) {
      return fsAsync(options, function (opts) {
        return fsWriteDescriptor(opts.fd, opts.data, opts.offset, opts.length, opts.position);
      });
    };
    manager.writeSync = function (fd, data, offset, length, position) {
      return fsWriteDescriptor(fd, data, offset, length, position);
    };
    manager.fstat = function (options) {
      return fsAsync(options, function (opts) { return fsFstatDescriptor(opts.fd); });
    };
    manager.fstatSync = function (fd) { return fsFstatDescriptor(fd); };
    manager.ftruncate = function (options) {
      return fsAsync(options, function (opts) { fsFtruncateDescriptor(opts.fd, opts.length); return {}; });
    };
    manager.ftruncateSync = function (fd, length) { fsFtruncateDescriptor(fd, length); };
    manager.getFileInfo = function (options) {
      return fsAsync(options, function (opts) { return fsFileInfo(opts.filePath, opts.digestAlgorithm); });
    };
    manager.getSavedFileList = function (options) {
      return fsAsync(options, function () { return { fileList: fsSavedFileList() }; });
    };
    manager.saveFile = function (options) {
      return fsAsync(options, function (opts) {
        return { savedFilePath: fsSaveFile(opts.tempFilePath, opts.filePath) };
      });
    };
    manager.saveFileSync = function (tempFilePath, filePath) { return fsSaveFile(tempFilePath, filePath); };
    manager.removeSavedFile = function (options) {
      return fsAsync(options, function (opts) { fsRemoveSavedFile(opts.filePath); return {}; });
    };

    fsManager = manager;
    return manager;
  }
  wx.getFileSystemManager = function () {
    return createFileSystemManager();
  };
  // The deprecated wx.* aliases delegate to the same manager, so their
  // callback/Promise and error behaviour cannot drift from the FileSystemManager.
  wx.saveFile = function (options) {
    return wx.getFileSystemManager().saveFile(options);
  };
  wx.getSavedFileList = function (options) {
    return wx.getFileSystemManager().getSavedFileList(options);
  };
  wx.getSavedFileInfo = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return fsAsync(opts, function (input) {
      var record = fsSavedFile(input.filePath, "getSavedFileInfo");
      return { size: record.entry.size || 0, createTime: record.entry.mtime || 0 };
    });
  };
  wx.removeSavedFile = function (options) {
    return wx.getFileSystemManager().removeSavedFile(options);
  };
  wx.getFileInfo = function (options) {
    return wx.getFileSystemManager().getFileInfo(options);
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
  wx.openAppAuthorizeSetting = function (options) {
    return asyncCall("wx.openAppAuthorizeSetting", {}, options);
  };
  wx.openSystemBluetoothSetting = function (options) {
    return asyncCall("wx.openSystemBluetoothSetting", {}, options);
  };
  // The dialer and the SMS composer belong to the OS, not to a WeChat service:
  // the host hands the number to the platform composer and settles the call when
  // the platform accepted it. The page never learns whether the user dialled or
  // sent anything, which matches WeChat.
  wx.makePhoneCall = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.makePhoneCall", { phoneNumber: requiredString(opts, "phoneNumber") }, opts);
  };
  wx.sendSms = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    var params = { phoneNumber: requiredString(opts, "phoneNumber") };
    if (opts.content !== undefined) {
      if (typeof opts.content !== "string") {
        throw { code: "API_INVALID_ARGUMENT", message: "content must be a string." };
      }
      params.content = opts.content;
    }
    return asyncCall("wx.sendSms", params, opts);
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
  // Connectivity changes are pushed by the host; the listeners live in the
  // engine and receive the same snapshot the platform reported.
  wx.onNetworkStatusChange = function (callback) {
    if (typeof callback !== "function") {
      throw { code: "API_INVALID_ARGUMENT", message: "callback must be a function." };
    }
    subscribe(networkStatusListeners, callback);
  };
  wx.offNetworkStatusChange = function (callback) {
    unsubscribe(networkStatusListeners, callback);
  };
  // The keyboard height is the host window's inset, pushed as it changes. The
  // listeners live in the engine; hide and selection travel to the WebView
  // because only the drawn page owns the focused <input>/<textarea>.
  wx.onKeyboardHeightChange = function (callback) {
    if (typeof callback !== "function") {
      throw { code: "API_INVALID_ARGUMENT", message: "callback must be a function." };
    }
    subscribe(keyboardHeightListeners, callback);
  };
  wx.offKeyboardHeightChange = function (callback) {
    unsubscribe(keyboardHeightListeners, callback);
  };
  wx.hideKeyboard = function (options) {
    return asyncCall("qchat.keyboard", { command: "hide" }, options);
  };
  wx.getSelectedTextRange = function (options) {
    return asyncCall("qchat.keyboard", { command: "selection" }, options);
  };
  // The screen controls belong to the host window: the page asks the platform to
  // keep the display awake or to change the app window's brightness, and the
  // host settles the call once the platform accepted it.
  wx.setKeepScreenOn = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    if (typeof opts.keepScreenOn !== "boolean") {
      throw { code: "API_INVALID_ARGUMENT", message: "keepScreenOn must be a boolean." };
    }
    return asyncCall("wx.setKeepScreenOn", { keepScreenOn: opts.keepScreenOn }, opts);
  };
  wx.getScreenBrightness = function (options) {
    return asyncCall("wx.getScreenBrightness", {}, options);
  };
  wx.setScreenBrightness = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    if (typeof opts.value !== "number" || !isFinite(opts.value) || opts.value < 0 || opts.value > 1) {
      throw { code: "API_INVALID_ARGUMENT", message: "value must be a number between 0 and 1." };
    }
    return asyncCall("wx.setScreenBrightness", { value: opts.value }, opts);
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
  wx.nextTick = function (callback) {
    if (typeof callback !== "function") throw { code: "API_INVALID_ARGUMENT", message: "callback must be a function." };
    microtask(callback);
  };

  // --------------------------------------------------------- animation ----
  var ANIMATION_METHODS = ["translateX", "translateY", "translateZ", "translate", "translate3d",
    "rotate", "rotateX", "rotateY", "rotateZ", "rotate3d",
    "scale", "scaleX", "scaleY", "scaleZ", "scale3d",
    "skew", "skewX", "skewY", "matrix", "matrix3d",
    "opacity", "backgroundColor", "width", "height"];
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
  wx.getPerformance = function () {
    return {
      now: function () { return Date.now() - perfOrigin; },
      timeOrigin: perfOrigin,
      memory: undefined,
      mark: function (name) {
        if (typeof name !== "string" || name.length === 0) throw { code: "API_INVALID_ARGUMENT", message: "mark needs a name." };
        perfAdd(name, "mark", perfNow(), 0);
      },
      measure: function (name, start, end) {
        if (typeof name !== "string" || name.length === 0) throw { code: "API_INVALID_ARGUMENT", message: "measure needs a name." };
        var from = typeof start === "number" ? start : 0;
        var to = typeof end === "number" ? end : perfNow();
        perfAdd(name, "measure", from, Math.max(0, to - from));
      },
      clearMarks: function (name) { perfClear("mark", name); },
      clearMeasures: function (name) { perfClear("measure", name); },
      addEntries: function (entries) {
        if (!Array.isArray(entries)) return;
        for (var index = 0; index < entries.length; index += 1) {
          var entry = entries[index];
          if (entry && typeof entry === "object" && typeof entry.name === "string") {
            perfAdd(entry.name, String(entry.entryType || "custom"), Number(entry.startTime) || 0, Number(entry.duration) || 0);
          }
        }
      },
      getEntries: function () { return entryList(perfEntries).getEntries(); },
      getEntriesByType: function (type) { return entryList(perfEntries).getEntriesByType(type); },
      getEntriesByName: function (name, type) { return entryList(perfEntries).getEntriesByName(name, type); },
      createObserver: function (callback) { return createPerfObserver(callback); },
      setBufferSize: function (size) {
        if (typeof size !== "number" || !isFinite(size) || size < 1) throw { code: "API_INVALID_ARGUMENT", message: "setBufferSize needs a positive number." };
        perfBufferSize = Math.floor(size);
        if (perfEntries.length > perfBufferSize) perfEntries.splice(0, perfEntries.length - perfBufferSize);
      }
    };
  };
  wx.reportPerformance = function (id, value, dimensions) {
    if (typeof id !== "string" || id.length === 0 || id.length > 128) {
      throw { code: "API_INVALID_ARGUMENT", message: "id must be a non-empty string." };
    }
    if (typeof value !== "number" || !isFinite(value) || value < 0) {
      throw { code: "API_INVALID_ARGUMENT", message: "value must be a non-negative number." };
    }
    perfAdd(id, "measure", perfNow(), value, dimensions);
    return asyncCall("wx.reportPerformance", { id: id, value: value, dimensions: clone(dimensions) }, {});
  };
  globalThis.PerformanceEntry = function PerformanceEntry(name, entryType, startTime, duration) {
    this.name = String(name);
    this.entryType = String(entryType);
    this.startTime = Number(startTime) || 0;
    this.duration = Number(duration) || 0;
  };
  globalThis.PerformanceEntry.prototype.toJSON = function () {
    return { name: this.name, entryType: this.entryType, startTime: this.startTime, duration: this.duration };
  };
  function perfNow() { return Date.now() - perfOrigin; }
  function perfAdd(name, entryType, startTime, duration, extra) {
    var entry = new globalThis.PerformanceEntry(name, entryType, startTime, duration);
    if (extra && typeof extra === "object") {
      for (var key in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, key) && entry[key] === undefined) entry[key] = clone(extra[key]);
      }
    }
    perfEntries.push(entry);
    if (perfEntries.length > perfBufferSize) perfEntries.splice(0, perfEntries.length - perfBufferSize);
    var observers = perfObservers.slice();
    for (var index = 0; index < observers.length; index += 1) {
      if (observers[index].types.indexOf(entryType) === -1) continue;
      try { observers[index].callback(entryList([entry]), observers[index].observer); } catch (error) { /* observer */ }
    }
    return entry;
  }
  function perfClear(type, name) {
    for (var index = perfEntries.length - 1; index >= 0; index -= 1) {
      var entry = perfEntries[index];
      if (entry.entryType !== type) continue;
      if (typeof name === "string" && entry.name !== name) continue;
      perfEntries.splice(index, 1);
    }
  }
  function entryList(entries) {
    return {
      getEntries: function () { return entries.slice(); },
      getEntriesByType: function (type) {
        return entries.filter(function (entry) { return entry.entryType === type; });
      },
      getEntriesByName: function (name, type) {
        return entries.filter(function (entry) {
          return entry.name === name && (type === undefined || entry.entryType === type);
        });
      }
    };
  }
  function createPerfObserver(callback) {
    if (typeof callback !== "function") throw { code: "API_INVALID_ARGUMENT", message: "createObserver needs a callback." };
    var observer = {
      observe: function (options) {
        var types = null;
        if (options && Array.isArray(options.entryTypes)) types = options.entryTypes.slice();
        else if (options && typeof options.type === "string") types = [options.type];
        if (!types) types = ["navigation", "render", "script", "measure", "resource", "custom"];
        perfObservers.push({ observer: observer, types: types, callback: callback });
        return observer;
      },
      disconnect: function () {
        for (var index = perfObservers.length - 1; index >= 0; index -= 1) {
          if (perfObservers[index].observer === observer) perfObservers.splice(index, 1);
        }
      }
    };
    return observer;
  }

  // --------------------------------------------------- idle callbacks ----
  wx.requestIdleCallback = function (callback, options) {
    if (typeof callback !== "function") throw { code: "API_INVALID_ARGUMENT", message: "requestIdleCallback needs a callback." };
    var opts = options && typeof options === "object" ? options : {};
    var timeout = typeof opts.timeout === "number" && opts.timeout > 0 ? opts.timeout : 0;
    idleSeq += 1;
    var id = idleSeq;
    var startedAt = Date.now();
    // An idle callback runs as soon as the turn is free; the timeout only
    // bounds how long it may wait. There is one JS thread, so a free turn is
    // one macrotask away.
    var delay = 1;
    var handle = nativeSetTimeout(function () {
      delete idleHandles[id];
      timers.delete(handle);
      var elapsed = Date.now() - startedAt;
      var budget = 8;
      callback({
        didTimeout: timeout > 0 && elapsed >= timeout,
        timeRemaining: function () { return Math.max(0, budget - (Date.now() - startedAt)); }
      });
    }, delay);
    timers.add(handle);
    idleHandles[id] = handle;
    return id;
  };
  wx.cancelIdleCallback = function (id) {
    var handle = idleHandles[id];
    if (handle === undefined) return;
    delete idleHandles[id];
    timers.delete(handle);
    nativeClearTimeout(handle);
  };
  wx.env = (function () {
    try {
      return syncCall("wx.getEnv", {});
    } catch (error) {
      return { USER_DATA_PATH: "qchat://usr" };
    }
  })();

  // ------------------------------------------------- renderer probes ----
  wx.getSkylineInfoSync = function () {
    return syncCall("wx.getSkylineInfoSync", {});
  };
  wx.getSkylineInfo = function (options) {
    return asyncFromSync("wx.getSkylineInfoSync", {}, options);
  };
  wx.getRendererUserAgent = function (options) {
    return asyncCall("wx.getRendererUserAgent", {}, options);
  };
  wx.getDeviceBenchmarkInfo = function (options) {
    return asyncCall("wx.getDeviceBenchmarkInfo", {}, options);
  };
  wx.getPluginUpdateManager = function (pluginId) {
    if (typeof pluginId !== "string" || pluginId.length === 0) {
      throw { code: "API_INVALID_ARGUMENT", message: "pluginId must be a non-empty string." };
    }
    throw { code: "API_UNSUPPORTED", message: "The plugin runtime is not available in this QChat build." };
  };
  wx.updateWeChatApp = function (options) {
    return asyncCall("wx.updateWeChatApp", {}, options);
  };
  wx.postMessageToReferrerPage = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    if (!opts.data || typeof opts.data !== "object") {
      throw { code: "API_INVALID_ARGUMENT", message: "data must be an object." };
    }
    return asyncCall("wx.postMessageToReferrerPage", { data: clone(opts.data) }, opts);
  };
  wx.postMessageToReferrerMiniProgram = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    if (!opts.data || typeof opts.data !== "object") {
      throw { code: "API_INVALID_ARGUMENT", message: "data must be an object." };
    }
    return asyncCall("wx.postMessageToReferrerMiniProgram", { data: clone(opts.data) }, opts);
  };
  wx.preloadWebview = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.preloadWebview", { num: opts.num }, opts);
  };
  wx.preloadSkylineView = function (options) {
    return asyncCall("wx.preloadSkylineView", {}, options);
  };
  wx.preloadAssets = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    return asyncCall("wx.preloadAssets", { data: clone(opts.data) }, opts);
  };
  wx.preDownloadSubpackage = function (options) {
    var opts = options && typeof options === "object" ? options : {};
    taskSeq.p += 1;
    var taskId = "t" + taskSeq.p;
    var task = { __qchatId: taskId, handlers: [] };
    task.onProgressUpdate = function (callback) {
      if (typeof callback === "function") task.handlers.push(callback);
      return task;
    };
    tasks[taskId] = task;
    var promise = asyncCall("wx.preDownloadSubpackage", { taskId: taskId, packageType: opts.packageType, name: opts.name }, opts);
    promise.then(function () { delete tasks[taskId]; }, function () { delete tasks[taskId]; });
    return task;
  };
  wx.getUserCryptoManager = function () {
    return {
      getRandomValues: function (array) {
        var view = array;
        if (view && view.byteLength !== undefined && !Array.isArray(view)) {
          var bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
          fillRandom(bytes);
          return view;
        }
        if (Array.isArray(view)) {
          for (var index = 0; index < view.length; index += 1) view[index] = Math.floor(Math.random() * 256);
          return view;
        }
        throw { code: "API_INVALID_ARGUMENT", message: "getRandomValues needs a typed array." };
      },
      getLatestUserKey: function (options) {
        return asyncCall("wx.getLatestUserKey", {}, options);
      }
    };
  };
  function fillRandom(bytes) {
    var cryptoObject = globalThis.crypto;
    if (cryptoObject && typeof cryptoObject.getRandomValues === "function") {
      cryptoObject.getRandomValues(bytes);
      return;
    }
    for (var index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  }
  function logManager(realtime, inheritedTags) {
    var filters = [];
    var tags = inheritedTags ? inheritedTags.slice() : [];
    var state = { startTime: Date.now(), runtimeVersion: String(host.runtimeVersion || ""), pageRoute: "" };
    function write(level) {
      return function () {
        var args = Array.prototype.slice.call(arguments);
        var line = "";
        try {
          line = args.map(function (value) {
            return typeof value === "string" ? value : JSON.stringify(value);
          }).join(" ");
        } catch (error) {
          line = String(args[0]);
        }
        if (filters.length > 0) {
          var matched = false;
          for (var index = 0; index < filters.length; index += 1) {
            if (line.indexOf(filters[index]) !== -1) { matched = true; break; }
          }
          if (!matched) return;
        }
        try {
          var prefix = tags.length > 0 ? "[" + tags.join("][") + "] " : "";
          console[level](prefix + line);
        } catch (error) {
          // A console that was replaced by the host still must not break the page.
        }
      };
    }
    var manager = {
      log: write("log"),
      info: write("log"),
      warn: write("warn"),
      error: write("error"),
      debug: write("debug"),
      setFilterMsg: function (msg) {
        if (typeof msg === "string" && msg.length > 0 && filters.indexOf(msg) === -1) filters.push(msg);
      },
      addFilterMsg: function (msg) {
        if (typeof msg === "string" && msg.length > 0 && filters.indexOf(msg) === -1) filters.push(msg);
      },
      getCurrentState: function () {
        return { startTime: state.startTime, runtimeVersion: state.runtimeVersion, pageRoute: currentPage() ? currentPage().route : "" };
      }
    };
    if (realtime) {
      manager.tag = function (tag) {
        var value = typeof tag === "string" ? tag : String(tag);
        if (value.length === 0 || tags.indexOf(value) !== -1) return manager;
        return logManager(true, tags.concat([value]));
      };
    }
    return manager;
  }
  wx.getLogManager = function () { return logManager(false); };
  wx.getRealtimeLogManager = function () { return logManager(true); };
  wx.setEnableDebug = function () { return undefined; };

  // ------------------------------------------------------ observers ----
  wx.createIntersectionObserver = function (_component, options) {
    return pageIntersectionObserver(options);
  };
  wx.createMediaQueryObserver = function (_component) {
    var observer = {};
    var media = null;
    observer.observe = function (descriptor, callback) {
      var query = "(min-width: " + (descriptor && descriptor.minWidth !== undefined ? descriptor.minWidth : 0) + "px)";
      if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
        media = window.matchMedia(query);
        if (typeof callback === "function") callback({ matches: media.matches });
      } else if (typeof callback === "function") {
        callback({ matches: false });
      }
      return observer;
    };
    observer.disconnect = function () { media = null; };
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
