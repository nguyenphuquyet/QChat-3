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
  var timers = new Set();
  var calls = Object.create(null);
  var callSeq = 0;
  // Task objects (upload/download/socket) live here; the host addresses them by
  // the id the SDK generated, never by a host handle (ADR 015).
  var tasks = Object.create(null);
  var taskSeq = { u: 0, d: 0, w: 0 };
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
  function isTab(route) { return TAB_PAGES.indexOf(route) !== -1; }

  function applyPath(target, key, value) {
    var parts = String(key).split(".");
    var cursor = target;
    for (var index = 0; index < parts.length - 1; index += 1) {
      var part = parts[index];
      if (FORBIDDEN[part]) throw new Error("forbidden setData path");
      if (!cursor[part] || typeof cursor[part] !== "object") cursor[part] = {};
      cursor = cursor[part];
    }
    var last = parts[parts.length - 1];
    if (FORBIDDEN[last]) throw new Error("forbidden setData path");
    cursor[last] = value;
  }

  function setData(patch) {
    var page = stack[stack.length - 1];
    if (!page) throw new Error("setData without a page");
    if (!patch || typeof patch !== "object") throw new Error("setData needs an object");
    for (var key in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) applyPath(page.data, key, clone(patch[key]));
    }
    if (opened.has(page.pageId)) {
      post("page.setData", { pageId: page.pageId, patch: clone(patch), data: clone(page.data) });
    }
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
    componentDefs[host.currentRoute] = options || {};
  };
  globalThis.getCurrentPages = function () { return stack.slice(); };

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

  function mountComponent(message) {
    var key = message && message.key;
    var path = message && message.path;
    if (typeof key !== "string" || key.length === 0 || typeof path !== "string" || path.length === 0) {
      return { ok: false, code: "API_INVALID_ARGUMENT", message: "A component mount needs a key and a path." };
    }
    var def = componentDefs[path];
    if (!def) return { ok: false, code: "COMPONENT_UNSUPPORTED", message: "No Component() definition for " + path };
    var created = false;
    var instance = componentInstances[key];
    if (!instance) {
      created = true;
      instance = {
        key: key,
        path: path,
        is: path,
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
      instance.selectComponent = function () { return null; };
      instance.selectAllComponents = function () { return []; };
      instance.createSelectorQuery = function () {
        throw { code: "API_UNSUPPORTED", message: "createSelectorQuery is not available in a component." };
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
    }

    var incoming = message.props && typeof message.props === "object" ? message.props : {};
    var names = Object.create(null);
    var declared = def.properties && typeof def.properties === "object" ? def.properties : {};
    var name;
    for (name in declared) if (Object.prototype.hasOwnProperty.call(declared, name)) names[name] = 1;
    for (name in incoming) if (Object.prototype.hasOwnProperty.call(incoming, name)) names[name] = 1;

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
        if (!created) runObserver(def, instance, name, next, previous);
      }
    }

    if (created) {
      instance.__mounting = true;
      try {
        callLifecycle(def, instance, "created");
        callLifecycle(def, instance, "attached");
        callLifecycle(def, instance, "ready");
      } finally {
        delete instance.__mounting;
      }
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
    methods[handler].call(instance, message.event || {});
    return { ok: true };
  }

  function unmountComponent(key) {
    var instance = typeof key === "string" ? componentInstances[key] : null;
    if (!instance) return { ok: true };
    var def = componentDefs[instance.path] || {};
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
    if (typeof options.onHide === "function") options.onHide.call(page);
    if (typeof options.onUnload === "function") options.onUnload.call(page);
    opened.delete(page.pageId);
    post("page.close", { pageId: page.pageId, route: page.route });
  }

  function openPage(route, query, pageId, hidePrevious) {
    var options = pageDefs[route];
    if (!options) return { ok: false, code: "NAVIGATION_INVALID_ROUTE" };
    if (stack.length >= MAX_STACK) return { ok: false, code: "NAVIGATION_STACK_LIMIT" };
    if (hidePrevious !== false) {
      var previous = stack[stack.length - 1];
      if (previous && typeof pageOptions(previous).onHide === "function") pageOptions(previous).onHide.call(previous);
    }
    var page = { pageId: pageId, route: route, data: clone(options.data || {}) };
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
    stack.push(page);
    try {
      if (typeof options.onLoad === "function") options.onLoad.call(page, query || {});
      if (typeof options.onShow === "function") options.onShow.call(page);
    } catch (cause) {
      stack.pop();
      throw cause;
    }
    post("page.open", { pageId: pageId, route: route, data: clone(page.data) });
    opened.add(pageId);
    return { ok: true, pageId: pageId, data: clone(page.data) };
  }

  globalThis.__qchatOpenPage = function (route, query, pageId) {
    return openPage(route, query, pageId);
  };

  // One primitive for every navigation API. The host allocates the page id and
  // loads the page module before calling this; the engine owns lifecycle and the
  // stack, and reports each change as a page.* message.
  globalThis.__qchatNavigate = function (kind, route, query, pageId) {
    if (kind === "open") return openPage(route, query, pageId);
    if (!pageDefs[route]) return { ok: false, code: "NAVIGATION_INVALID_ROUTE" };

    if (kind === "redirect") {
      if (stack.length === 0) return { ok: false, code: "NAVIGATION_INVALID_ROUTE" };
      unload(stack.pop());
      return openPage(route, query, pageId, false);
    }

    if (kind === "reLaunch") {
      while (stack.length > 0) unload(stack.pop());
      return openPage(route, query, pageId);
    }

    if (kind === "switchTab") {
      if (!isTab(route)) return { ok: false, code: "NAVIGATION_NO_TAB_BAR" };
      var existing = -1;
      for (var index = 0; index < stack.length; index += 1) if (stack[index].route === route) existing = index;
      if (existing === -1) {
        while (stack.length > 0) unload(stack.pop());
        return openPage(route, {}, pageId);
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
    options[handler].call(page, message.event || message);
    return { ok: true };
  };

  globalThis.__qchatAppLaunch = function (options) {
    if (app && typeof app.onLaunch === "function") app.onLaunch.call(app, options || {});
    if (app && typeof app.onShow === "function") app.onShow.call(app, options || {});
    return { ok: true };
  };
  globalThis.__qchatAppHide = function () {
    if (app && typeof app.onHide === "function") app.onHide.call(app);
    return { ok: true };
  };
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

  function asyncCall(method, params, options) {
    var opts = options && typeof options === "object" ? options : {};
    var promise = globalThis.__qchatCall(method, params || {});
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

  function requiredString(options, name) {
    if (!options || typeof options[name] !== "string" || options[name].length === 0) {
      throw { code: "API_INVALID_ARGUMENT", message: name + " must be a non-empty string." };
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
    return params;
  }

  var wx = {};
  wx.navigateTo = function (options) {
    var params = { url: requiredString(options, "url") };
    return asyncCall("wx.navigateTo", params, options);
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
      frontColor: requiredString(opts, "frontColor"),
      backgroundColor: requiredString(opts, "backgroundColor"),
    };
    if (opts.animation !== undefined) params.animation = clone(opts.animation);
    return asyncCall("wx.setNavigationBarColor", params, opts);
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
    if (fields && fields.node === true && result.tag === "canvas") {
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
    function NodesRef(selector, all) {
      this.__qchatSelector = selector;
      this.__qchatAll = all;
      this.__qchatFields = {};
      this.__qchatCallback = null;
    }
    NodesRef.prototype.fields = function (fields, callback) {
      this.__qchatFields = fields || {};
      this.__qchatCallback = typeof callback === "function" ? callback : null;
      queries.push(this);
      return this;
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
    query.exec = function (callback) {
      var list = queries.slice(0);
      var promises = [];
      for (var index = 0; index < list.length; index += 1) {
        promises.push(asyncCall("qchat.query", {
          selector: list[index].__qchatSelector,
          all: list[index].__qchatAll,
          fields: list[index].__qchatFields
        }));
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
      "bezierCurveTo", "quadraticCurveTo", "arc", "rect", "fill", "stroke", "clip",
      "fillRect", "strokeRect", "clearRect", "fillText", "strokeText", "translate",
      "rotate", "scale", "drawImage"];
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
  // runtime version has no audio surface and no file manager (ADR 015). They
  // fail loudly instead of returning a half-working object.
  wx.createInnerAudioContext = function () {
    throw { code: "API_UNSUPPORTED", message: "wx.createInnerAudioContext is not available in this runtime version." };
  };
  wx.getFileSystemManager = function () {
    throw { code: "API_UNSUPPORTED", message: "wx.getFileSystemManager is not available in this runtime version." };
  };

  wx.getSystemInfoSync = function () {
    return syncCall("wx.getSystemInfoSync", {});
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
