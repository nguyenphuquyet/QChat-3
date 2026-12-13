/**
 * Service-side bridge that makes a `type="2d"` `<canvas>` draw through the
 * WebView instead of a native canvas.
 *
 * Why this exists
 * ---------------
 * A `type="2d"` canvas is a *node* the logic layer hands to the page:
 * `createSelectorQuery().select('#id').fields({ node: true }).exec(cb)` resolves
 * `res[0].node`, and the page draws on `node.getContext('2d')`. The official
 * base library builds that node from the platform it was booted as
 * (`WAService.js`, `Av()`):
 *
 * - `ios` / `android` → a native canvas object (`NativeGlobal`, i.e.
 *   `WeixinCanvas` / `HTMLCanvasView`) that a device composites over the
 *   WebView. The pixels never cross the JS bridge.
 * - `devtools` → a `<canvas>` in the *service* document, which only works when
 *   the service and the view share one document (the WeChat IDE).
 *
 * QChat runs the service and the page in two WebViews, so neither path can put
 * a pixel on screen: the native object does not exist, and a canvas in the
 * service document is never shown. What the view *does* support is the legacy
 * action stream: `wx-canvas` listens for `canvasActionsChanged` and replays
 * `{ method, data }` actions onto its own `<canvas>`, then answers
 * `onDrawCanvas`.
 *
 * So this bridge teaches `type="2d"` canvases to speak that stream:
 *
 * 1. `wx.createSelectorQuery(...).exec()` results are post-processed and every
 *    resolved canvas node is replaced by a node that implements the standard
 *    `CanvasRenderingContext2D` surface.
 * 2. The replacement records through the base library's own legacy context
 *    (`wx.createCanvasContext`), which is the encoder the view's replay
 *    understands: colours, gradients, text, paths, transforms and shadow state
 *    are all encoded exactly as the base library encodes them.
 * 3. The recorded batch is published as `canvasActionsChanged` once per task,
 *    so a frame is one small payload instead of one message per call.
 *
 * Nothing here reimplements the base library: `wx.createCanvasContext` and the
 * `canvasActionsChanged` protocol are its own, and the view replays them with
 * its own code.
 */
export const CANVAS_BRIDGE_SOURCE = String.raw`(function () {
  if (typeof wx !== "object" || !wx) return;
  if (wx.__qchatCanvasBridge) return;
  if (typeof wx.createSelectorQuery !== "function") return;
  if (typeof wx.createCanvasContext !== "function") return;

  var MAX_BATCH = 400;
  var sequence = 0;
  var wrapped = {};

  function bridge() {
    if (typeof WeixinJSBridge !== "undefined" && WeixinJSBridge) return WeixinJSBridge;
    if (typeof window !== "undefined" && window && window.WeixinJSBridge) return window.WeixinJSBridge;
    return null;
  }

  // The view that owns the page on top of the stack. An empty list broadcasts,
  // which is correct but wasteful; the id keeps the payload on one page.
  function webviewIds() {
    try {
      var pages = typeof getCurrentPages === "function" ? getCurrentPages() : [];
      var page = pages && pages.length ? pages[pages.length - 1] : null;
      var id = page && page.__wxWebviewId__;
      return typeof id === "number" ? [id] : [];
    } catch (error) {
      return [];
    }
  }

  function publish(canvasNumber, actions) {
    if (!actions || !actions.length) return;
    var api = bridge();
    if (!api || typeof api.publish !== "function") return;
    try {
      // A service publish reaches a view subscriber as the inner data of this
      // envelope, which is the shape the base library's own publish helper
      // sends ({ data, options }); a bare object arrives as undefined.
      api.publish(
        "canvasActionsChanged",
        {
          data: {
            canvasNumber: canvasNumber,
            cid: ++sequence,
            actions: actions,
            // The page owns the surface: it clears and transforms the canvas
            // itself, so the view must not pre-clear or re-scale it.
            reserve: true
          },
          options: { timestamp: Date.now() }
        },
        webviewIds()
      );
    } catch (error) {
      console.error("qchat canvas publish", error);
    }
  }

  var measureContext = null;
  function textContext() {
    if (measureContext !== null) return measureContext;
    measureContext = false;
    try {
      if (typeof document !== "undefined" && document && typeof document.createElement === "function") {
        var element = document.createElement("canvas");
        var context = element && typeof element.getContext === "function" ? element.getContext("2d") : null;
        if (context) measureContext = context;
      }
    } catch (error) {
      measureContext = false;
    }
    return measureContext || null;
  }

  var FORWARD_PROPERTIES = [
    "fillStyle", "strokeStyle", "lineWidth", "lineCap", "lineJoin", "miterLimit",
    "font", "textAlign", "textBaseline", "globalAlpha", "globalCompositeOperation",
    "shadowBlur", "shadowColor", "shadowOffsetX", "shadowOffsetY", "lineDashOffset"
  ];

  // Methods with the same name and semantics on the legacy context, which
  // encodes them into the action stream the view replays.
  var FORWARD_METHODS = [
    "save", "restore", "scale", "rotate", "translate", "transform", "setTransform",
    "beginPath", "closePath", "moveTo", "lineTo", "quadraticCurveTo", "bezierCurveTo",
    "arc", "arcTo", "rect", "fill", "stroke", "clip",
    "fillRect", "strokeRect", "clearRect", "fillText", "strokeText", "drawImage",
    "setLineDash", "getLineDash"
  ];

  function createContext(canvasNumber) {
    var legacy = wx.createCanvasContext("__qchat_canvas__" + canvasNumber);
    var scheduled = false;
    // Properties the legacy encoder has no slot for. They are still readable, so
    // feature-detecting pages keep working; they simply do not reach the view.
    var local = {
      imageSmoothingEnabled: true,
      imageSmoothingQuality: "low",
      filter: "none",
      direction: "ltr",
      letterSpacing: "0px",
      wordSpacing: "0px",
      fontKerning: "auto",
      textRendering: "auto"
    };

    function flush() {
      scheduled = false;
      if (!legacy || typeof legacy.getActions !== "function") return;
      var actions = legacy.getActions();
      publish(canvasNumber, actions);
    }

    function schedule() {
      if (scheduled) return;
      scheduled = true;
      // Batch everything one task records into a single publish, which is what
      // makes a full chart repaint one small message.
      setTimeout(flush, 0);
    }

    function after() {
      if (!legacy || !legacy.actions) return;
      if (legacy.actions.length >= MAX_BATCH) flush();
      else schedule();
    }

    function pushAction(action) {
      if (!legacy || !legacy.actions) return;
      legacy.actions.push(action);
      after();
    }

    var context = {};
    var i;

    context.actions = legacy ? legacy.actions : [];
    context.canvas = null;

    for (i = 0; i < FORWARD_PROPERTIES.length; i++) {
      (function (name) {
        if (!legacy) return;
        Object.defineProperty(context, name, {
          enumerable: true,
          get: function () {
            try {
              return legacy[name];
            } catch (error) {
              return undefined;
            }
          },
          set: function (value) {
            try {
              legacy[name] = value;
              after();
            } catch (error) {
              /* an encoder that rejects a value must not break the page */
            }
          }
        });
      })(FORWARD_PROPERTIES[i]);
    }

    var localNames = Object.keys(local);
    for (i = 0; i < localNames.length; i++) {
      (function (name) {
        Object.defineProperty(context, name, {
          enumerable: true,
          get: function () { return local[name]; },
          set: function (value) { local[name] = value; }
        });
      })(localNames[i]);
    }

    for (i = 0; i < FORWARD_METHODS.length; i++) {
      (function (name) {
        if (!legacy || typeof legacy[name] !== "function") return;
        Object.defineProperty(context, name, {
          enumerable: true,
          writable: true,
          value: function () {
            var result = legacy[name].apply(legacy, arguments);
            after();
            return result;
          }
        });
      })(FORWARD_METHODS[i]);
    }

    // Gradients and patterns are opaque handles created by the encoder; the page
    // only stores them and assigns them to a fill/stroke style.
    context.createLinearGradient = function () {
      var gradient = legacy.createLinearGradient.apply(legacy, arguments);
      after();
      return gradient;
    };
    context.createRadialGradient = function () {
      var gradient = (legacy.createRadialGradient || legacy.createCircularGradient).apply(legacy, arguments);
      after();
      return gradient;
    };
    context.createCircularGradient = function () {
      var gradient = legacy.createCircularGradient.apply(legacy, arguments);
      after();
      return gradient;
    };
    context.createPattern = function () {
      var pattern = legacy.createPattern.apply(legacy, arguments);
      after();
      return pattern;
    };

    context.measureText = function (text) {
      var target = textContext();
      if (target) {
        try {
          target.font = context.font || "10px sans-serif";
          return target.measureText(String(text));
        } catch (error) {
          /* fall through to the encoder */
        }
      }
      return legacy.measureText(String(text));
    };

    context.createImageData = function (width, height) {
      var target = textContext();
      if (target && typeof target.createImageData === "function") {
        return target.createImageData.apply(target, arguments);
      }
      return { width: Number(width) || 0, height: Number(height) || 0, data: [] };
    };

    // The page may size, clear and transform the surface itself; the vector
    // actions it records are the only thing that has to cross the bridge.
    context.getImageData = function () {
      var target = textContext();
      if (target && typeof target.getImageData === "function") {
        return target.getImageData.apply(target, arguments);
      }
      return { width: 0, height: 0, data: [] };
    };
    context.putImageData = function () {};

    if (!context.resetTransform) {
      context.resetTransform = function () { context.setTransform(1, 0, 0, 1, 0, 0); };
    }
    if (!context.isPointInPath) {
      context.isPointInPath = function () { return false; };
    }

    return {
      context: context,
      push: pushAction,
      flush: flush
    };
  }

  function createNode(node, canvasNumber) {
    var recorder = null;
    var width = 300;
    var height = 150;
    var frames = {};

    function ensure() {
      if (!recorder) {
        recorder = createContext(canvasNumber);
        // Standard surface: ctx.canvas is the node it was created from.
        recorder.context.canvas = shim;
      }
      return recorder;
    }

    function resize(method, value) {
      var size = Number(value);
      if (!isFinite(size) || size < 0) return;
      ensure().push({ method: method, data: [size] });
    }

    var shim = {
      __qchatCanvasNode: true,
      id: canvasNumber,
      canvasNumber: canvasNumber,
      getContext: function (type) {
        if (type !== "2d") return node.getContext ? node.getContext(type) : null;
        return ensure().context;
      },
      createImage: function () {
        return typeof node.createImage === "function" ? node.createImage() : null;
      },
      createImageData: function () {
        return ensure().context.createImageData.apply(null, arguments);
      },
      createPath2D: function () {
        return typeof node.createPath2D === "function" ? node.createPath2D.apply(node, arguments) : null;
      },
      requestAnimationFrame: function (callback) {
        var id = setTimeout(function () {
          delete frames[id];
          try {
            callback(Date.now());
          } catch (error) {
            console.error("qchat canvas frame", error);
          }
        }, 16);
        frames[id] = true;
        return id;
      },
      cancelAnimationFrame: function (id) {
        if (id in frames) delete frames[id];
        clearTimeout(id);
      },
      toDataURL: function () { return ""; }
    };

    Object.defineProperty(shim, "width", {
      enumerable: true,
      get: function () { return width; },
      set: function (value) {
        width = Number(value) || 0;
        resize("setWidth", width);
      }
    });
    Object.defineProperty(shim, "height", {
      enumerable: true,
      get: function () { return height; },
      set: function (value) {
        height = Number(value) || 0;
        resize("setHeight", height);
      }
    });

    if (node && typeof node.width === "number") width = node.width;
    if (node && typeof node.height === "number") height = node.height;

    return shim;
  }

  function wrap(node) {
    if (!node || node.__qchatCanvasNode) return node;
    var raw = node.id;
    var canvasNumber =
      typeof raw === "number" ? raw : typeof raw === "string" && raw ? Number(raw) : NaN;
    if (!isFinite(canvasNumber)) return node;
    var existing = wrapped[canvasNumber];
    if (existing && existing.source === node) return existing.node;
    var shim = createNode(node, canvasNumber);
    wrapped[canvasNumber] = { source: node, node: shim };
    return shim;
  }

  function mapEntry(entry) {
    if (!entry || typeof entry !== "object") return;
    if (entry.node && typeof entry.node.getContext === "function") {
      entry.node = wrap(entry.node);
      return;
    }
    if (Array.isArray(entry)) {
      for (var i = 0; i < entry.length; i++) mapEntry(entry[i]);
    }
  }

  function mapResults(results) {
    if (Array.isArray(results)) {
      for (var i = 0; i < results.length; i++) mapEntry(results[i]);
    }
    return results;
  }

  // wx.createSelectorQuery() returns a fresh object per call, and every
  // chainable call (select, fields, ...) returns yet another object from a
  // different class. exec is a plain method on each of those prototypes, so
  // the only reliable hook is to wrap the prototypes themselves as they are
  // reached: instrument the root, then instrument whatever a chained call
  // returns.
  var instrumented = [];
  var CHAIN_METHODS = [
    "select",
    "selectAll",
    "selectViewport",
    "in",
    "fields",
    "boundingClientRect",
    "scrollOffset",
    "node",
    "context",
    "computedStyle",
    "size"
  ];

  function firstTime(proto) {
    for (var i = 0; i < instrumented.length; i++) {
      if (instrumented[i] === proto) return false;
    }
    instrumented.push(proto);
    return true;
  }

  function patchExec(proto) {
    var descriptor = Object.getOwnPropertyDescriptor(proto, "exec");
    if (!descriptor) return;
    var original = descriptor.value;
    if (typeof original !== "function") {
      original = proto.exec;
      if (typeof original !== "function") return;
    }
    Object.defineProperty(proto, "exec", {
      configurable: true,
      writable: true,
      enumerable: !!descriptor.enumerable,
      value: function (callback) {
        if (typeof callback !== "function") return original.apply(this, arguments);
        return original.call(this, function (results) {
          return callback(mapResults(results));
        });
      }
    });
  }

  function patchChainMethod(proto, name) {
    var descriptor = Object.getOwnPropertyDescriptor(proto, name);
    if (!descriptor) return;
    var original = descriptor.value;
    if (typeof original !== "function") return;
    Object.defineProperty(proto, name, {
      configurable: true,
      writable: true,
      enumerable: !!descriptor.enumerable,
      value: function () {
        return instrument(original.apply(this, arguments));
      }
    });
  }

  function instrument(object) {
    if (!object || typeof object !== "object") return object;
    var proto = Object.getPrototypeOf(object);
    while (proto && proto !== Object.prototype) {
      if (firstTime(proto)) {
        patchExec(proto);
        for (var i = 0; i < CHAIN_METHODS.length; i++) {
          patchChainMethod(proto, CHAIN_METHODS[i]);
        }
      }
      proto = Object.getPrototypeOf(proto);
    }
    return object;
  }

  var original = wx.createSelectorQuery;
  // wx exposes its APIs through getters, so assigning
  // wx.createSelectorQuery can be silently ignored. The prototypes are the
  // hook that always sticks: patch one real query object, and every later
  // query instance inherits the patched select/fields/exec.
  try {
    instrument(original.apply(wx, []));
  } catch (error) {
    console.error("qchat canvas bridge: selector query unavailable", error);
  }

  wx.__qchatCanvasBridge = true;
})();`;
