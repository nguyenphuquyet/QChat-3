/**
 * In-page web components (specification section 7).
 *
 * Every component is a real custom element drawn inside the system WebView.
 * The renderer creates the element, sets attributes and appends text; the
 * element itself owns its shadow DOM, styling and DOM events. No component
 * ever reads page data or touches the bridge: it only emits DOM `CustomEvent`s,
 * which the View Runtime forwards to the Service Runtime.
 *
 * P0 and P1 are always drawn here. A P2 component is drawn only when the
 * registry does not mark it `Unsupported`; an unsupported one is rejected by
 * the compiler (`COMPONENT_UNSUPPORTED`) instead of rendering a blank element.
 *
 * `COMPONENTS_SOURCE` is the script the WebView loads once. It is dependency
 * free and uses only standard DOM APIs available in the minimum WebView.
 */

import { COMPONENT_REGISTRY, type ComponentDefinition } from "@qchat/miniapp-contracts";

export interface WebComponentDefinition {
  /** WeChat component name (`view`, `scroll-view`, ...). */
  name: string;
  /** Registered custom-element tag. */
  tag: string;
  /** Properties reflected as attributes. */
  observedAttributes: readonly string[];
  /** DOM events the component emits. */
  events: readonly string[];
}

const P0: readonly string[] = COMPONENT_REGISTRY
  .filter((component) => component.priority === "P0")
  .map((component) => component.name);

const P1: readonly string[] = COMPONENT_REGISTRY
  .filter((component) => component.priority === "P1")
  .map((component) => component.name);

/**
 * P2 components this runtime draws. A P2 marked `Unsupported` is not a web
 * component: the compiler refuses it before a page can render a blank box.
 */
const P2_SUPPORTED: readonly string[] = COMPONENT_REGISTRY
  .filter((component) => component.priority === "P2" && component.status !== "Unsupported")
  .map((component) => component.name);

const P2_UNSUPPORTED: readonly string[] = COMPONENT_REGISTRY
  .filter((component) => component.priority === "P2" && component.status === "Unsupported")
  .map((component) => component.name);

export const WEB_COMPONENTS: readonly WebComponentDefinition[] = COMPONENT_REGISTRY
  .filter(
    (component) =>
      component.priority === "P0" ||
      component.priority === "P1" ||
      (component.priority === "P2" && component.status !== "Unsupported"),
  )
  .map((component: ComponentDefinition): WebComponentDefinition => ({
    name: component.name,
    tag: `wx-${component.name}`,
    observedAttributes: component.properties,
    events: component.events,
  }));

export function webComponentByName(name: string): WebComponentDefinition | undefined {
  return WEB_COMPONENTS.find((component) => component.name === name);
}

export function webComponentByTag(tag: string): WebComponentDefinition | undefined {
  return WEB_COMPONENTS.find((component) => component.tag === tag);
}

/** True when every P0 registry component has a web component. */
export function p0ComponentsCovered(): boolean {
  return P0.every((name) => WEB_COMPONENTS.some((component) => component.name === name));
}

/** True when every P1 registry component has a web component. */
export function p1ComponentsCovered(): boolean {
  return P1.every((name) => WEB_COMPONENTS.some((component) => component.name === name));
}

/**
 * True when every P2 component is accounted for: a supported one has a web
 * component and an `Unsupported` one deliberately does not. A silent blank
 * element is the failure this check exists to catch.
 */
export function p2ComponentsAccountedFor(): boolean {
  return (
    P2_SUPPORTED.every((name) => WEB_COMPONENTS.some((component) => component.name === name)) &&
    P2_UNSUPPORTED.every((name) => !WEB_COMPONENTS.some((component) => component.name === name))
  );
}

/** `bindinput` detail shape; also what the web component dispatches. */
export function inputEventDetail(value: string, cursor = value.length, keyCode = 0): Record<string, unknown> {
  return { value, cursor, keyCode };
}

/** `bindscroll` detail shape. */
export function scrollEventDetail(state: {
  scrollTop: number;
  scrollLeft: number;
  scrollHeight: number;
  scrollWidth: number;
  deltaX?: number;
  deltaY?: number;
}): Record<string, unknown> {
  return {
    scrollTop: state.scrollTop,
    scrollLeft: state.scrollLeft,
    scrollHeight: state.scrollHeight,
    scrollWidth: state.scrollWidth,
    deltaX: state.deltaX ?? 0,
    deltaY: state.deltaY ?? 0,
  };
}

/** `bindload` / `binderror` detail for `image`. */
export function imageEventDetail(width: number, height: number): Record<string, unknown> {
  return { width, height };
}

/**
 * The WebView bootstrap. It registers every P0 component once. The source is
 * kept as a string so the Flutter host can inject it into the WebView without a
 * bundler; the Node tests parse and execute it against a minimal DOM shim.
 */
export const COMPONENTS_SOURCE = String.raw`
(function () {
  "use strict";
  if (!window.customElements || typeof HTMLElement === "undefined") return;

  function define(tag, ctor) {
    if (!customElements.get(tag)) customElements.define(tag, ctor);
  }
  function emit(element, type, detail) {
    element.dispatchEvent(new CustomEvent(type, { detail: detail || {}, bubbles: true, composed: true }));
  }
  function boolAttr(element, name, fallback) {
    var value = element.getAttribute(name);
    if (value === null) return fallback;
    return value !== "false";
  }
  function numberAttr(element, name, fallback) {
    var raw = element.getAttribute(name);
    // Number(null) is 0, so an absent attribute must be checked before the
    // conversion or every default would silently become zero.
    if (raw === null || raw === "") return fallback;
    var value = Number(raw);
    return isFinite(value) ? value : fallback;
  }
  function base(observed, css, build, update) {
    return class extends HTMLElement {
      static get observedAttributes() { return observed; }
      connectedCallback() {
        if (!this.__qchatBuilt) {
          this.__qchatBuilt = true;
          this.__qchatRoot = this.attachShadow({ mode: "open" });
          // The build function owns the shadow content and most components
          // replace it with root.innerHTML, which drops anything appended
          // before it. Build first, then attach the stylesheet, so the :host
          // rules that give wx-view its block box and wx-text its inline box
          // always exist (STATUS.md 22.32).
          build.call(this, this.__qchatRoot);
          this.__qchatStyle = document.createElement("style");
          this.__qchatStyle.textContent = css;
          this.__qchatRoot.appendChild(this.__qchatStyle);
        }
        if (update) update.call(this);
        this.__qchatKeepStyle();
      }
      attributeChangedCallback() {
        if (this.__qchatBuilt && update) update.call(this);
        this.__qchatKeepStyle();
      }
      /** Reattach the stylesheet if a later update replaced the shadow content. */
      __qchatKeepStyle() {
        var root = this.__qchatRoot;
        var style = this.__qchatStyle;
        if (root && style && root.childNodes.indexOf(style) < 0) root.appendChild(style);
      }
      disconnectedCallback() {
        if (this.__qchatCleanup) this.__qchatCleanup();
      }
    };
  }

  var pageMetaSequence = 0;
  var HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
  function textStyleFor(color) {
    if (!color || !HEX_COLOR.test(color)) return null;
    var hex = color.slice(1);
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    if (hex.length > 6) hex = hex.slice(0, 6);
    var red = parseInt(hex.slice(0, 2), 16);
    var green = parseInt(hex.slice(2, 4), 16);
    var blue = parseInt(hex.slice(4, 6), 16);
    var luma = 0.299 * red + 0.587 * green + 0.114 * blue;
    return luma >= 160 ? "white" : "black";
  }
  var PAGE_META_CSS = ":host{display:none}";
  var PageMeta = base(
    ["background-color", "background-text-style", "navigation-bar-background-color",
     "navigation-bar-title-text", "navigation-bar-text-style", "navigation-style",
     "page-style", "root-font-size"],
    PAGE_META_CSS,
    function (root) {
      root.innerHTML = "";
      var self = this;
      var scheduled = false;
      pageMetaSequence += 1;
      this.__qchatMetaToken = "m" + pageMetaSequence;
      this.__qchatReportMeta = function () {
        var hook = window.__qchatSystemEvent;
        if (typeof hook !== "function") return;
        var meta = {};
        var fields = [
          ["background-color", "backgroundColor"],
          ["background-text-style", "backgroundTextStyle"],
          ["navigation-bar-background-color", "navigationBarBackgroundColor"],
          ["navigation-bar-title-text", "navigationBarTitleText"],
          ["navigation-bar-text-style", "navigationBarTextStyle"],
          ["navigation-style", "navigationStyle"],
          ["page-style", "pageStyle"],
          ["root-font-size", "rootFontSize"]
        ];
        for (var index = 0; index < fields.length; index += 1) {
          var value = self.getAttribute(fields[index][0]);
          if (value !== null && value !== "") meta[fields[index][1]] = value;
        }
        // A child <navigation-bar> overrides the page-meta attributes. QChat has
        // no in-page title bar, so only the system-UI values travel to the host.
        var nav = null;
        if (typeof self.querySelector === "function") {
          nav = self.querySelector("wx-navigation-bar") || self.querySelector("navigation-bar");
        }
        if (nav) {
          var title = nav.getAttribute("title");
          if (title !== null && title !== "") meta.navigationBarTitleText = title;
          var background = nav.getAttribute("background-color") || nav.getAttribute("background");
          if (background && HEX_COLOR.test(background)) meta.navigationBarBackgroundColor = background;
          var front = nav.getAttribute("front-color") || nav.getAttribute("color");
          var textStyle = textStyleFor(front);
          if (textStyle) meta.navigationBarTextStyle = textStyle;
        }
        hook("page-meta", { token: self.__qchatMetaToken, meta: meta });
      };
      // The renderer appends a page's children after the page-meta connects, so
      // the first report has to wait one microtask; a later attribute change on
      // the child <navigation-bar> arrives through the observer.
      this.__qchatScheduleMeta = function () {
        if (scheduled) return;
        scheduled = true;
        Promise.resolve().then(function () {
          scheduled = false;
          if (self.__qchatReportMeta) self.__qchatReportMeta();
        });
      };
      if (typeof MutationObserver === "function") {
        this.__qchatMetaObserver = new MutationObserver(function () { self.__qchatScheduleMeta(); });
        this.__qchatMetaObserver.observe(this, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["title", "color", "background", "front-color", "background-color"]
        });
      }
      // A page that is replaced disconnects its <page-meta>; the view ignores a
      // null whose token is no longer the active page, so a stale teardown can
      // never clear the page that replaced it.
      this.__qchatCleanup = function () {
        if (self.__qchatMetaObserver) self.__qchatMetaObserver.disconnect();
        var hook = window.__qchatSystemEvent;
        if (typeof hook === "function") hook("page-meta", { token: self.__qchatMetaToken, meta: null });
      };
    },
    function () {
      if (this.__qchatReportMeta) this.__qchatReportMeta();
    }
  );

  var NAVIGATOR_CSS = ":host{display:block;box-sizing:border-box}";
  var Navigator = base(
    ["url", "open-type", "delta", "target", "app-id", "path", "extra-data", "version",
     "hover-class", "hover-stop-propagation", "hover-start-time", "hover-stay-time"],
    NAVIGATOR_CSS,
    function (root) {
      root.innerHTML = "<slot></slot>";
      var self = this;
      var pending = false;
      var hoverTimer = null;
      var hoverActive = false;
      function hoverName() {
        var value = self.getAttribute("hover-class");
        return value === null ? "navigator-hover" : value;
      }
      function startHover() {
        var name = hoverName();
        if (name === "none") return;
        var delay = numberAttr(self, "hover-start-time", 50);
        hoverTimer = setTimeout(function () {
          hoverActive = true;
          self.classList.add(name);
        }, delay);
      }
      function endHover() {
        clearTimeout(hoverTimer);
        if (!hoverActive) return;
        hoverActive = false;
        var name = hoverName();
        var stay = numberAttr(self, "hover-stay-time", 400);
        setTimeout(function () { if (name !== "none") self.classList.remove(name); }, stay);
      }
      function navigate() {
        // A tap while the host is still answering is dropped: WeChat never
        // pushes two pages from one double tap.
        if (pending) return;
        var hook = window.__qchatSystemEvent;
        if (typeof hook !== "function") return;
        var request = {
          url: self.getAttribute("url") || "",
          openType: self.getAttribute("open-type") || "navigate",
          delta: numberAttr(self, "delta", 1),
          target: self.getAttribute("target") || "self"
        };
        pending = true;
        var outcome;
        try {
          outcome = hook("navigator", request);
        } catch (cause) {
          pending = false;
          emit(self, "fail", { errMsg: "navigator:fail" });
          emit(self, "complete", { errMsg: "navigator:fail" });
          return;
        }
        Promise.resolve(outcome).then(function (value) {
          pending = false;
          var detail = value && typeof value === "object" ? value : {};
          if (detail.ok === true) {
            emit(self, "success", detail);
            emit(self, "complete", detail);
          } else {
            emit(self, "fail", detail);
            emit(self, "complete", detail);
          }
        }, function () {
          pending = false;
          emit(self, "fail", { errMsg: "navigator:fail" });
          emit(self, "complete", { errMsg: "navigator:fail" });
        });
      }
      this.addEventListener("click", navigate);
      this.addEventListener("touchstart", function (event) {
        if (boolAttr(self, "hover-stop-propagation", false)) event.stopPropagation();
        startHover();
      }, { passive: true });
      this.addEventListener("touchend", endHover, { passive: true });
      this.addEventListener("touchcancel", endHover, { passive: true });
    },
    null
  );

  var VIEW_CSS = ":host{display:block;box-sizing:border-box}";

  /**
   * The animation attribute. The SDK's wx.createAnimation().export() returns
   * "{ actions: [{ animates: [{ type, args }], option: { transition } }] }".
   * The View turns each step into a Web Animations keyframe. A cancelled
   * animation is replaced, and the animation* events bubble from the host so
   * bindanimationstart / bindanimationend / bindanimationiteration work.
   */
  function animationTransform(state) {
    // matrix/matrix3d are absolute: they replace the composed transform.
    if (state.matrix !== null) return "matrix(" + state.matrix.join(",") + ")";
    if (state.matrix3d !== null) return "matrix3d(" + state.matrix3d.join(",") + ")";
    var parts = [];
    if (state.translateX !== 0 || state.translateY !== 0 || state.translateZ !== 0) {
      parts.push("translate3d(" + state.translateX + "px," + state.translateY + "px," +
        state.translateZ + "px)");
    }
    if (state.rotate !== 0) parts.push("rotate(" + state.rotate + "deg)");
    if (state.rotateX !== 0) parts.push("rotateX(" + state.rotateX + "deg)");
    if (state.rotateY !== 0) parts.push("rotateY(" + state.rotateY + "deg)");
    if (state.rotateZ !== 0) parts.push("rotateZ(" + state.rotateZ + "deg)");
    if (state.rotate3d !== null) {
      parts.push("rotate3d(" + state.rotate3d[0] + "," + state.rotate3d[1] + "," +
        state.rotate3d[2] + "," + state.rotate3d[3] + "deg)");
    }
    if (state.scale !== 1) parts.push("scale(" + state.scale + ")");
    if (state.scaleX !== 1) parts.push("scaleX(" + state.scaleX + ")");
    if (state.scaleY !== 1) parts.push("scaleY(" + state.scaleY + ")");
    if (state.scaleZ !== 1) parts.push("scaleZ(" + state.scaleZ + ")");
    if (state.scale3d !== null) {
      parts.push("scale3d(" + state.scale3d[0] + "," + state.scale3d[1] + "," +
        state.scale3d[2] + ")");
    }
    if (state.skew !== null) parts.push("skew(" + state.skew[0] + "deg," + state.skew[1] + "deg)");
    if (state.skewX !== 0) parts.push("skewX(" + state.skewX + "deg)");
    if (state.skewY !== 0) parts.push("skewY(" + state.skewY + "deg)");
    return parts.length === 0 ? "none" : parts.join(" ");
  }

  function animationLength(value) {
    if (typeof value === "string") return value;
    var number = Number(value);
    return isFinite(number) ? number + "px" : null;
  }

  function animationNumbers(args, count) {
    if (args.length < count) return null;
    var values = [];
    for (var index = 0; index < count; index += 1) {
      var value = Number(args[index]);
      if (!isFinite(value)) return null;
      values.push(value);
    }
    return values;
  }

  function animationStep(state, animate) {
    var args = animate.args || [];
    var first = Number(args[0]);
    var second = Number(args[1]);
    switch (animate.type) {
      case "translateX": state.translateX += isFinite(first) ? first : 0; break;
      case "translateY": state.translateY += isFinite(first) ? first : 0; break;
      case "translateZ": state.translateZ += isFinite(first) ? first : 0; break;
      case "translate":
        state.translateX += isFinite(first) ? first : 0;
        state.translateY += isFinite(second) ? second : 0;
        break;
      case "translate3d": {
        var move = animationNumbers(args, 3);
        if (move !== null) {
          state.translateX += move[0];
          state.translateY += move[1];
          state.translateZ += move[2];
        }
        break;
      }
      case "rotate": state.rotate += isFinite(first) ? first : 0; break;
      case "rotateX": state.rotateX += isFinite(first) ? first : 0; break;
      case "rotateY": state.rotateY += isFinite(first) ? first : 0; break;
      case "rotateZ": state.rotateZ += isFinite(first) ? first : 0; break;
      case "rotate3d": {
        var spin = animationNumbers(args, 4);
        if (spin !== null) state.rotate3d = spin;
        break;
      }
      case "scale": state.scale = isFinite(first) ? first : state.scale; break;
      case "scaleX": state.scaleX = isFinite(first) ? first : state.scaleX; break;
      case "scaleY": state.scaleY = isFinite(first) ? first : state.scaleY; break;
      case "scaleZ": state.scaleZ = isFinite(first) ? first : state.scaleZ; break;
      case "scale3d": {
        var size = animationNumbers(args, 3);
        if (size !== null) state.scale3d = size;
        break;
      }
      case "skew": {
        var slant = animationNumbers(args, 2);
        if (slant !== null) state.skew = slant;
        break;
      }
      case "skewX": state.skewX += isFinite(first) ? first : 0; break;
      case "skewY": state.skewY += isFinite(first) ? first : 0; break;
      case "matrix": {
        var matrix = animationNumbers(args, 6);
        if (matrix !== null) state.matrix = matrix;
        break;
      }
      case "matrix3d": {
        var matrix3d = animationNumbers(args, 16);
        if (matrix3d !== null) state.matrix3d = matrix3d;
        break;
      }
      case "top": state.top = animationLength(args[0]); break;
      case "right": state.right = animationLength(args[0]); break;
      case "bottom": state.bottom = animationLength(args[0]); break;
      case "left": state.left = animationLength(args[0]); break;
      case "opacity": state.opacity = isFinite(first) ? first : state.opacity; break;
      case "backgroundColor":
        state.backgroundColor = typeof args[0] === "string" ? args[0] : state.backgroundColor;
        break;
      case "width": state.width = typeof args[0] === "string" ? args[0] : args[0] + "px"; break;
      case "height": state.height = typeof args[0] === "string" ? args[0] : args[0] + "px"; break;
    }
  }

  function animationFrames(actions) {
    var steps = [];
    var total = 0;
    for (var index = 0; index < actions.length; index += 1) {
      var action = actions[index] || {};
      var transition = (action.option && action.option.transition) || {};
      var duration = Number(transition.duration);
      var delay = Number(transition.delay);
      var timing = {
        duration: isFinite(duration) && duration > 0 ? duration : 400,
        delay: isFinite(delay) && delay > 0 ? delay : 0,
        easing: typeof transition.timingFunction === "string" ? transition.timingFunction : "ease"
      };
      total += timing.delay + timing.duration;
      steps.push({ animates: action.animates || [], timing: timing });
    }
    if (steps.length === 0 || total <= 0) return null;

    var state = {
      translateX: 0, translateY: 0, translateZ: 0,
      rotate: 0, rotateX: 0, rotateY: 0, rotateZ: 0, rotate3d: null,
      scale: 1, scaleX: 1, scaleY: 1, scaleZ: 1, scale3d: null,
      skew: null, skewX: 0, skewY: 0, matrix: null, matrix3d: null,
      top: null, right: null, bottom: null, left: null,
      opacity: 1, backgroundColor: null, width: null, height: null
    };
    var frames = [{ offset: 0, transform: animationTransform(state), opacity: state.opacity }];
    var elapsed = 0;
    for (var stepIndex = 0; stepIndex < steps.length; stepIndex += 1) {
      var step = steps[stepIndex];
      elapsed += step.timing.delay;
      for (var animateIndex = 0; animateIndex < step.animates.length; animateIndex += 1) {
        animationStep(state, step.animates[animateIndex] || {});
      }
      elapsed += step.timing.duration;
      var offset = Math.min(1, elapsed / total);
      var frame = {
        offset: offset,
        transform: animationTransform(state),
        opacity: state.opacity,
        easing: step.timing.easing
      };
      if (state.backgroundColor !== null) frame.backgroundColor = state.backgroundColor;
      if (state.width !== null) frame.width = state.width;
      if (state.height !== null) frame.height = state.height;
      if (state.top !== null) frame.top = state.top;
      if (state.right !== null) frame.right = state.right;
      if (state.bottom !== null) frame.bottom = state.bottom;
      if (state.left !== null) frame.left = state.left;
      frames.push(frame);
    }
    if (frames.length === 1) frames.push(frames[0]);
    return { frames: frames, total: total };
  }

  function dispatchAnimationEvent(element, type) {
    var event;
    if (typeof CustomEvent === "function") {
      event = new CustomEvent(type, { bubbles: true, composed: true, detail: {} });
    } else {
      return;
    }
    element.dispatchEvent(event);
  }

  function applyViewAnimation(element) {
    var raw = element.getAttribute("animation");
    if (raw === null || raw === "") return;
    if (element.__qchatAnimationRaw === raw) return;
    element.__qchatAnimationRaw = raw;
    if (element.__qchatAnimationRun) {
      try { element.__qchatAnimationRun.cancel(); } catch (cause) { /* already gone */ }
      element.__qchatAnimationRun = null;
    }
    var data;
    try {
      data = JSON.parse(raw);
    } catch (cause) {
      return;
    }
    if (!data || !Array.isArray(data.actions)) return;
    var plan = animationFrames(data.actions);
    if (!plan) return;
    if (typeof element.animate === "function") {
      var run = element.animate(plan.frames, { duration: plan.total, easing: "linear", fill: "both" });
      element.__qchatAnimationRun = run;
      dispatchAnimationEvent(element, "animationstart");
      if (run && typeof run.addEventListener === "function") {
        run.addEventListener("finish", function () {
          dispatchAnimationEvent(element, "animationend");
          element.__qchatAnimationRun = null;
        });
      } else if (run) {
        run.onfinish = function () {
          dispatchAnimationEvent(element, "animationend");
          element.__qchatAnimationRun = null;
        };
      }
    } else {
      // No Web Animations API (very old WebView or the Node DOM shim): settle
      // on the last frame and still deliver the lifecycle events.
      var last = plan.frames[plan.frames.length - 1];
      element.style.transform = last.transform;
      element.style.opacity = String(last.opacity);
      if (last.backgroundColor) element.style.backgroundColor = last.backgroundColor;
      if (last.top) element.style.top = last.top;
      if (last.right) element.style.right = last.right;
      if (last.bottom) element.style.bottom = last.bottom;
      if (last.left) element.style.left = last.left;
      dispatchAnimationEvent(element, "animationstart");
      setTimeout(function () { dispatchAnimationEvent(element, "animationend"); }, plan.total);
    }
  }

  var View = base(
    ["hover-class", "hover-start-time", "hover-stay-time", "hover-stop-propagation", "animation"],
    VIEW_CSS,
    function (root) {
      root.innerHTML = "<slot></slot>";
      var self = this;
      var timer = null;
      var active = false;
      function start() {
        if (!self.getAttribute("hover-class")) return;
        if (self.hasAttribute("disabled")) return;
        var delay = numberAttr(self, "hover-start-time", 50);
        timer = setTimeout(function () {
          active = true;
          self.classList.add(self.getAttribute("hover-class"));
        }, delay);
      }
      function end() {
        clearTimeout(timer);
        if (!active) return;
        active = false;
        var stay = numberAttr(self, "hover-stay-time", 400);
        var className = self.getAttribute("hover-class");
        setTimeout(function () { if (className) self.classList.remove(className); }, stay);
      }
      this.addEventListener("touchstart", function (event) {
        if (boolAttr(self, "hover-stop-propagation", false)) event.stopPropagation();
        start();
      }, { passive: true });
      this.addEventListener("touchend", end, { passive: true });
      this.addEventListener("touchcancel", end, { passive: true });
    },
    function () { applyViewAnimation(this); }
  );

  var TEXT_CSS = ":host{display:inline;white-space:normal;word-break:break-word}" +
    ":host([selectable=\"true\"]){user-select:text;-webkit-user-select:text}" +
    ":host([user-select=\"true\"]){user-select:text;-webkit-user-select:text}" +
    ":host([space]){white-space:pre-wrap}";
  function transformText(element) {
    if (element.__qchatTransforming) return;
    var decode = boolAttr(element, "decode", false);
    var space = element.getAttribute("space");
    if (!decode && !space) return;
    element.__qchatTransforming = true;
    try {
      var walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, null);
      var node;
      while ((node = walker.nextNode())) {
        var text = node.nodeValue || "";
        if (decode) {
          text = text.replace(/&nbsp;/g, "\u00a0").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
            .replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
        }
        if (space === "ensp") text = text.replace(/ /g, "\u2002");
        else if (space === "emsp") text = text.replace(/ /g, "\u2003");
        else if (space === "nbsp") text = text.replace(/ /g, "\u00a0");
        if (text !== node.nodeValue) node.nodeValue = text;
      }
    } finally {
      element.__qchatTransforming = false;
    }
  }
  var Text = base(
    ["selectable", "user-select", "space", "decode"],
    TEXT_CSS,
    function (root) {
      root.innerHTML = "<slot></slot>";
      var self = this;
      if (typeof MutationObserver !== "undefined") {
        this.__qchatObserver = new MutationObserver(function () { transformText(self); });
        this.__qchatObserver.observe(this, { childList: true, subtree: true, characterData: true });
        this.__qchatCleanup = function () {
          if (self.__qchatObserver) self.__qchatObserver.disconnect();
        };
      }
    },
    function () { transformText(this); }
  );

  var IMAGE_CSS = ":host{display:inline-block;overflow:hidden}" +
    "img{display:block;width:100%;height:100%;border:0}";
  var Image = base(
    ["src", "mode", "lazy-load", "show-menu-by-longpress", "webp"],
    IMAGE_CSS,
    function (root) {
      root.innerHTML = "<img part=\"image\" alt=\"\" />";
      var image = root.querySelector("img");
      var self = this;
      image.addEventListener("load", function () {
        emit(self, "load", { width: image.naturalWidth, height: image.naturalHeight });
      });
      image.addEventListener("error", function () {
        emit(self, "error", { errMsg: "image load failed" });
      });
      this.__qchatImage = image;
    },
    function () {
      var image = this.__qchatImage;
      if (!image) return;
      var src = this.getAttribute("src");
      if (src !== null && image.getAttribute("src") !== src) image.setAttribute("src", src);
      var mode = this.getAttribute("mode") || "scaleToFill";
      if (mode === "aspectFit") image.style.objectFit = "contain";
      else if (mode === "aspectFill") image.style.objectFit = "cover";
      else if (mode === "widthFix") { image.style.width = "100%"; image.style.height = "auto"; }
      else image.style.objectFit = "fill";
      image.loading = boolAttr(this, "lazy-load", false) ? "lazy" : "eager";
    }
  );

  var BUTTON_CSS = ":host{display:inline-block;box-sizing:border-box;padding:8px 16px;" +
    "border:1px solid rgba(0,0,0,.12);border-radius:6px;background:#f7f7f7;color:inherit;font:inherit;" +
    "cursor:pointer;-webkit-tap-highlight-color:transparent;vertical-align:middle;text-align:center}" +
    ":host([size=mini]){padding:3px 10px;font-size:12px}" +
    ":host([type=primary]){background:var(--qchat-primary,#3b82f6);color:#fff;border-color:transparent}" +
    ":host([type=warn]){background:#dc2626;color:#fff;border-color:transparent}" +
    ":host([plain]){background:transparent;color:inherit}" +
    ":host([disabled]){opacity:.5;cursor:not-allowed}" +
    ":host([loading])::before{content:\"\";display:inline-block;vertical-align:middle;width:12px;" +
    "height:12px;margin-right:6px;border:2px solid currentColor;border-right-color:transparent;" +
    "border-radius:50%;animation:qchat-spin .8s linear infinite}" +
    "button{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;height:100%;" +
    "margin:0;padding:0;border:0;background:transparent;color:inherit;font:inherit;cursor:inherit}" +
    "@keyframes qchat-spin{to{transform:rotate(360deg)}}";
  var Button = base(
    ["size", "type", "plain", "disabled", "loading", "form-type", "open-type", "hover-class",
      "hover-start-time", "hover-stay-time", "hover-stop-propagation", "session-from",
      "send-message-title", "send-message-path", "show-message-card", "lang", "app-parameter"],
    BUTTON_CSS,
    function (root) {
      root.innerHTML = "<button part=\"button\"><slot></slot></button>";
      var button = root.querySelector("button");
      var self = this;
      var timer = null;
      var hover = null;
      function hoverClass() {
        var name = self.getAttribute("hover-class");
        // WeChat's button defaults to its own pressed style, unlike view.
        if (name === null) return "button-hover";
        return name === "none" ? "" : name;
      }
      function start() {
        if (self.hasAttribute("disabled")) return;
        var name = hoverClass();
        if (!name) return;
        clearTimeout(timer);
        timer = setTimeout(function () {
          hover = name;
          button.classList.add(name);
        }, numberAttr(self, "hover-start-time", 20));
      }
      function end() {
        clearTimeout(timer);
        if (!hover) return;
        var name = hover;
        hover = null;
        setTimeout(function () { button.classList.remove(name); }, numberAttr(self, "hover-stay-time", 70));
      }
      button.addEventListener("touchstart", function (event) {
        if (boolAttr(self, "hover-stop-propagation", false)) event.stopPropagation();
        start();
      }, { passive: true });
      button.addEventListener("touchend", end, { passive: true });
      button.addEventListener("touchcancel", end, { passive: true });
      button.addEventListener("click", function (event) {
        if (self.hasAttribute("disabled")) return;
        emit(self, "tap", { x: event.clientX, y: event.clientY });
        var formType = self.getAttribute("form-type");
        if (formType === "submit") emit(self, "formsubmit", {});
        else if (formType === "reset") emit(self, "formreset", {});
      });
      button.addEventListener("contextmenu", function (event) {
        if (self.hasAttribute("disabled")) event.preventDefault();
      });
      this.__qchatButton = button;
    },
    function () {
      var button = this.__qchatButton;
      if (!button) return;
      button.dataset.size = this.getAttribute("size") || "default";
      button.dataset.type = this.getAttribute("type") || "default";
      button.dataset.plain = String(boolAttr(this, "plain", false));
      button.dataset.loading = String(boolAttr(this, "loading", false));
      button.disabled = boolAttr(this, "disabled", false);
      button.setAttribute("aria-busy", String(boolAttr(this, "loading", false)));
      // The open-type contact payload: the host reads these off the element
      // when the tap is routed, so they must be reflected where the bridge can
      // see them even though this runtime has no contact sheet.
      var openType = this.getAttribute("open-type");
      if (openType) button.dataset.openType = openType;
      else delete button.dataset.openType;
      var fields = ["session-from", "send-message-title", "send-message-path", "show-message-card",
        "lang", "app-parameter"];
      for (var index = 0; index < fields.length; index += 1) {
        var key = fields[index];
        var value = this.getAttribute(key);
        if (value === null) delete button.dataset[key];
        else button.dataset[key] = value;
      }
    }
  );

  var INPUT_CSS = ":host{display:block}" +
    "input{display:block;width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid rgba(0,0,0,.14);" +
    "border-radius:6px;background:transparent;color:inherit;font:inherit;outline:none}" +
    "input:focus{border-color:var(--qchat-primary,#3b82f6)}" +
    "input[disabled]{opacity:.5}";
  var Input = base(
    ["value", "type", "password", "placeholder", "placeholder-style", "placeholder-class", "name",
      "disabled", "maxlength", "focus", "auto-focus", "confirm-type", "confirm-hold",
      "cursor-spacing", "adjust-position", "hold-keyboard", "selection-start", "selection-end"],
    INPUT_CSS,
    function (root) {
      root.innerHTML = "<input part=\"input\" />";
      var input = root.querySelector("input");
      var self = this;
      input.addEventListener("input", function () {
        emit(self, "input", { value: input.value, cursor: input.selectionStart || 0, keyCode: 0 });
      });
      input.addEventListener("focus", function () { emit(self, "focus", { value: input.value, height: 0 }); });
      input.addEventListener("blur", function () { emit(self, "blur", { value: input.value }); });
      input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") emit(self, "confirm", { value: input.value });
      });
      this.__qchatInput = input;
    },
    function () {
      var input = this.__qchatInput;
      if (!input) return;
      var password = boolAttr(this, "password", false);
      var type = password ? "password" : (this.getAttribute("type") || "text");
      input.type = type === "number" || type === "digit" || type === "idcard" ? "text" : type;
      var value = this.getAttribute("value");
      if (value !== null && input.value !== value) input.value = value;
      var placeholder = this.getAttribute("placeholder");
      if (placeholder !== null) input.placeholder = placeholder;
      input.disabled = boolAttr(this, "disabled", false);
      var maxlength = this.getAttribute("maxlength");
      if (maxlength !== null) input.maxLength = Number(maxlength) || 140;
      input.setAttribute("enterkeyhint", this.getAttribute("confirm-type") || "done");
      input.name = this.getAttribute("name") || "";
      var placeholderStyle = this.getAttribute("placeholder-style");
      if (placeholderStyle) input.setAttribute("data-placeholder-style", placeholderStyle);
      else input.removeAttribute("data-placeholder-style");
      var placeholderClass = this.getAttribute("placeholder-class");
      if (placeholderClass) input.setAttribute("data-placeholder-class", placeholderClass);
      else input.removeAttribute("data-placeholder-class");
      var keyboardHints = ["confirm-hold", "cursor-spacing", "adjust-position", "hold-keyboard"];
      for (var hintIndex = 0; hintIndex < keyboardHints.length; hintIndex += 1) {
        var hint = keyboardHints[hintIndex];
        if (this.hasAttribute(hint)) input.setAttribute("data-" + hint, this.getAttribute(hint) || "");
        else input.removeAttribute("data-" + hint);
      }
      var start = this.getAttribute("selection-start");
      var end = this.getAttribute("selection-end");
      if (start !== null && typeof input.setSelectionRange === "function") {
        input.setSelectionRange(Number(start) || 0, end === null ? Number(start) || 0 : Number(end) || 0);
      }
      if (boolAttr(this, "auto-focus", false) && (!document.activeElement || document.activeElement !== input)) input.focus();
      if (boolAttr(this, "focus", false) && (!document.activeElement || document.activeElement !== input)) input.focus();
    }
  );

  var SCROLL_CSS = ":host{display:block;position:relative;overflow:hidden}" +
    ".frame{position:relative;width:100%;height:100%;overflow:hidden}" +
    ".refresher{position:absolute;left:0;right:0;top:0;height:0;overflow:hidden;z-index:1;" +
    "display:flex;align-items:center;justify-content:center;box-sizing:border-box}" +
    ".refresher[data-style=none]{display:none}" +
    ".spinner{width:18px;height:18px;border:2px solid rgba(0,0,0,.28);border-right-color:transparent;" +
    "border-radius:50%;animation:qchat-spin .8s linear infinite}" +
    ".refresher[data-style=white] .spinner{border-color:rgba(255,255,255,.65);border-right-color:transparent}" +
    ".scroll{position:absolute;left:0;right:0;top:0;bottom:0;overflow:hidden;-webkit-overflow-scrolling:touch}" +
    ".scroll[data-x=true]{overflow-x:auto}" +
    ".scroll[data-y=true]{overflow-y:auto}" +
    ".scroll[data-x=true][data-y=true]{overflow:auto}" +
    ".scroll[data-flex=true]{display:flex}" +
    ".scroll[data-flex=true][data-y=true]:not([data-x=true]){flex-direction:column}" +
    ".scroll[data-scrollbar=false]{scrollbar-width:none}" +
    ".scroll[data-scrollbar=false]::-webkit-scrollbar{display:none}" +
    ".scroll[data-bounces=false]{overscroll-behavior:contain}" +
    ".scroll[data-anchoring=false]{overflow-anchor:none}" +
    ":host([enable-flex]) ::slotted(*){flex-shrink:0}" +
    "@keyframes qchat-spin{to{transform:rotate(360deg)}}";
  /** Scroll an element, using the native smooth path when the WebView has it. */
  function scrollToPosition(scroller, top, left, animate) {
    if (typeof scroller.scrollTo === "function") {
      try {
        scroller.scrollTo({ top: top, left: left, behavior: animate ? "smooth" : "auto" });
        return;
      } catch (error) {
        // Older WebViews only accept the two-argument form.
        try {
          scroller.scrollTo(left, top);
          return;
        } catch (ignored) {}
      }
    }
    scroller.scrollTop = top;
    scroller.scrollLeft = left;
  }
  var ScrollView = base(
    ["scroll-x", "scroll-y", "upper-threshold", "lower-threshold", "scroll-top", "scroll-left",
      "enhanced", "show-scrollbar", "enable-flex", "scroll-with-animation", "bounces",
      "enable-back-to-top", "scroll-anchoring", "fast-deceleration", "scroll-into-view",
      "refresher-enabled", "refresher-threshold", "refresher-default-style",
      "refresher-background", "refresher-triggered"],
    SCROLL_CSS,
    function (root) {
      root.innerHTML = "<div class=\"frame\" part=\"frame\">" +
        "<div class=\"refresher\" part=\"refresher\" data-style=\"black\"><span class=\"spinner\"></span></div>" +
        "<div class=\"scroll\" part=\"scroll\"><slot></slot></div></div>";
      var self = this;
      var scroller = root.querySelector(".scroll");
      var refresher = root.querySelector(".refresher");
      var lastTop = 0;
      var lastLeft = 0;
      var queued = false;
      var pull = { active: false, dragging: false, startY: 0, startX: 0, distance: 0 };
      var refresh = { offset: 0, triggered: false, attrState: false };
      this.__qchatScroller = scroller;
      this.__qchatRefresher = refresher;
      this.__qchatPull = pull;
      this.__qchatRefresh = refresh;
      this.__qchatLastInto = null;
      refresh.attrState = boolAttr(this, "refresher-triggered", false);

      function threshold() { return Math.max(1, numberAttr(self, "refresher-threshold", 45)); }
      function refresherEnabled() { return boolAttr(self, "refresher-enabled", false); }
      function animateScroll() { return boolAttr(self, "scroll-with-animation", false); }

      function setOffset(offset, animate) {
        refresh.offset = offset;
        refresher.style.height = offset > 0 ? offset + "px" : "0px";
        scroller.style.transition = animate ? "transform 200ms ease" : "none";
        scroller.style.transform = offset > 0 ? "translateY(" + offset + "px)" : "";
      }
      this.__qchatSetRefreshOffset = setOffset;

      scroller.addEventListener("scroll", function () {
        if (queued) return;
        queued = true;
        requestAnimationFrame(function () {
          queued = false;
          var top = scroller.scrollTop;
          var left = scroller.scrollLeft;
          emit(self, "scroll", {
            scrollTop: top, scrollLeft: left,
            scrollHeight: scroller.scrollHeight, scrollWidth: scroller.scrollWidth,
            deltaX: left - lastLeft, deltaY: top - lastTop
          });
          var upper = numberAttr(self, "upper-threshold", 50);
          var lower = numberAttr(self, "lower-threshold", 50);
          var horizontal = boolAttr(self, "scroll-x", false) && !boolAttr(self, "scroll-y", false);
          if (horizontal) {
            if (left <= upper && lastLeft > upper) emit(self, "scrolltoupper", { direction: "left" });
            if (left + scroller.clientWidth >= scroller.scrollWidth - lower &&
              lastLeft + scroller.clientWidth < scroller.scrollWidth - lower) {
              emit(self, "scrolltolower", { direction: "right" });
            }
          } else {
            if (top <= upper && lastTop > upper) emit(self, "scrolltoupper", { direction: "top" });
            if (top + scroller.clientHeight >= scroller.scrollHeight - lower &&
              lastTop + scroller.clientHeight < scroller.scrollHeight - lower) {
              emit(self, "scrolltolower", { direction: "bottom" });
            }
          }
          lastTop = top;
          lastLeft = left;
        });
      }, { passive: true });

      // Pull to refresh. Touch events (not pointer events) are used because only
      // a non-passive touchmove can stop the WebView's own overscroll while the
      // finger is dragging the refresher open.
      function onTouchStart(event) {
        if (!refresherEnabled() || refresh.triggered) return;
        if (scroller.scrollTop > 0) return;
        var touch = event.touches && event.touches[0];
        if (!touch) return;
        pull.active = true;
        pull.dragging = false;
        pull.startY = touch.clientY;
        pull.startX = touch.clientX;
        pull.distance = 0;
      }
      function onTouchMove(event) {
        if (!pull.active) return;
        var touch = event.touches && event.touches[0];
        if (!touch) return;
        var dy = touch.clientY - pull.startY;
        var dx = touch.clientX - pull.startX;
        if (!pull.dragging) {
          if (dy <= 4 || Math.abs(dx) > Math.abs(dy)) {
            if (dy <= 0) pull.active = false;
            return;
          }
          pull.dragging = true;
        }
        if (scroller.scrollTop > 0 && dy > 0) {
          // The scroller was moved by the same gesture; stop owning it.
          pull.active = false;
          pull.dragging = false;
          setOffset(0, false);
          return;
        }
        if (typeof event.preventDefault === "function") event.preventDefault();
        var limit = threshold();
        var distance = Math.max(0, dy);
        var damped = distance <= limit ? distance : limit + (distance - limit) * 0.4;
        pull.distance = damped;
        setOffset(damped, false);
        emit(self, "refresherpulling", { dy: damped });
      }
      function onTouchEnd() {
        if (!pull.active) return;
        pull.active = false;
        if (!pull.dragging) return;
        pull.dragging = false;
        if (pull.distance >= threshold()) {
          refresh.triggered = true;
          setOffset(threshold(), true);
          emit(self, "refresherrefresh", { dy: pull.distance });
        } else {
          setOffset(0, true);
          emit(self, "refresherrestore", {});
        }
        pull.distance = 0;
      }
      scroller.addEventListener("touchstart", onTouchStart, { passive: true });
      scroller.addEventListener("touchmove", onTouchMove, { passive: false });
      scroller.addEventListener("touchend", onTouchEnd, { passive: true });
      scroller.addEventListener("touchcancel", onTouchEnd, { passive: true });
      this.__qchatCleanup = function () {
        scroller.removeEventListener("touchstart", onTouchStart);
        scroller.removeEventListener("touchmove", onTouchMove);
        scroller.removeEventListener("touchend", onTouchEnd);
        scroller.removeEventListener("touchcancel", onTouchEnd);
      };

      // scroll-into-view: the id must be a valid CSS identifier.
      function scrollIntoView(id) {
        if (!id || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(id)) return;
        // The target is a light-DOM child of the host (the slot only projects
        // it), so it is not a descendant of the shadow scroller.
        var target = null;
        try {
          target = self.querySelector("#" + id);
        } catch (error) {
          target = null;
        }
        if (!target) return;
        var top = 0;
        var left = 0;
        if (typeof target.getBoundingClientRect === "function" &&
          typeof scroller.getBoundingClientRect === "function") {
          var box = target.getBoundingClientRect();
          var frame = scroller.getBoundingClientRect();
          top = scroller.scrollTop + (box.top - frame.top);
          left = scroller.scrollLeft + (box.left - frame.left);
        } else {
          top = target.offsetTop || 0;
          left = target.offsetLeft || 0;
        }
        scrollToPosition(scroller, top, left, animateScroll());
      }
      this.scrollToTop = function () { scrollToPosition(scroller, 0, 0, true); };
      this.__qchatScrollInto = scrollIntoView;
    },
    function () {
      var scroller = this.__qchatScroller;
      var refresher = this.__qchatRefresher;
      if (!scroller || !refresher) return;
      scroller.dataset.x = String(boolAttr(this, "scroll-x", false));
      scroller.dataset.y = String(boolAttr(this, "scroll-y", false));
      scroller.dataset.scrollbar = String(boolAttr(this, "show-scrollbar", true));
      scroller.dataset.flex = String(boolAttr(this, "enable-flex", false));
      scroller.dataset.bounces = String(boolAttr(this, "bounces", true));
      scroller.dataset.anchoring = String(boolAttr(this, "scroll-anchoring", false));
      scroller.dataset.fastDeceleration = String(boolAttr(this, "fast-deceleration", false));
      scroller.dataset.backToTop = String(boolAttr(this, "enable-back-to-top", false));
      refresher.dataset.style = this.getAttribute("refresher-default-style") || "black";
      var background = this.getAttribute("refresher-background");
      refresher.style.background = background || "";

      var refresh = this.__qchatRefresh;
      if (refresh) {
        var attr = boolAttr(this, "refresher-triggered", false);
        if (attr !== refresh.attrState) {
          refresh.attrState = attr;
          if (attr) {
            refresh.triggered = true;
            if (typeof this.__qchatSetRefreshOffset === "function") {
              this.__qchatSetRefreshOffset(numberAttr(this, "refresher-threshold", 45), true);
            }
          } else if (refresh.triggered) {
            refresh.triggered = false;
            if (typeof this.__qchatSetRefreshOffset === "function") this.__qchatSetRefreshOffset(0, true);
            emit(this, "refresherrestore", {});
          }
        } else if (attr && refresh.offset === 0 && typeof this.__qchatSetRefreshOffset === "function") {
          this.__qchatSetRefreshOffset(numberAttr(this, "refresher-threshold", 45), false);
        }
        if (!boolAttr(this, "refresher-enabled", false) && refresh.offset > 0) {
          refresh.triggered = false;
          if (typeof this.__qchatSetRefreshOffset === "function") this.__qchatSetRefreshOffset(0, false);
        }
      }

      // A controlled scroll position only moves the scroller when the requested
      // value changes: re-applying it on every unrelated attribute change would
      // yank the view back while the user is reading.
      var animate = boolAttr(this, "scroll-with-animation", false);
      if (this.hasAttribute("scroll-top")) {
        var top = numberAttr(this, "scroll-top", 0);
        if (top !== this.__qchatAppliedTop) {
          this.__qchatAppliedTop = top;
          scrollToPosition(scroller, top, scroller.scrollLeft, animate);
        }
      } else {
        this.__qchatAppliedTop = null;
      }
      if (this.hasAttribute("scroll-left")) {
        var left = numberAttr(this, "scroll-left", 0);
        if (left !== this.__qchatAppliedLeft) {
          this.__qchatAppliedLeft = left;
          scrollToPosition(scroller, scroller.scrollTop, left, animate);
        }
      } else {
        this.__qchatAppliedLeft = null;
      }
      var into = this.getAttribute("scroll-into-view");
      if (into && into !== this.__qchatLastInto) {
        this.__qchatLastInto = into;
        if (typeof this.__qchatScrollInto === "function") this.__qchatScrollInto(into);
      } else if (!into) {
        this.__qchatLastInto = null;
      }
    }
  );

  function clearChildren(node) {
    if (!node) return;
    while (node.childNodes && node.childNodes.length > 0) {
      if (typeof node.removeChild === "function") node.removeChild(node.childNodes[0]);
      else { node.innerHTML = ""; break; }
    }
  }
  function jsonAttr(element, name, fallback) {
    var raw = element.getAttribute(name);
    if (raw === null || raw === "") return fallback;
    try {
      var parsed = JSON.parse(raw);
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch (error) {
      return fallback;
    }
  }
  /** A CSS custom property, through the real style API or the test shim. */
  function styleVar(element, name, value) {
    if (!element.style) return;
    if (typeof element.style.setProperty === "function") element.style.setProperty(name, value);
    else element.style[name] = value;
  }
  /** The pointer of a pointer/touch/mouse event, in client coordinates. */
  function pointOf(event) {
    var source = event;
    if (event.touches && event.touches.length > 0) source = event.touches[0];
    else if (event.changedTouches && event.changedTouches.length > 0) source = event.changedTouches[0];
    return {
      x: Number(source.clientX) || 0,
      y: Number(source.clientY) || 0,
      count: event.touches ? event.touches.length : 1
    };
  }
  /**
   * Drag lifecycle over pointer events, with a touch fallback. Components get
   * start/move/end callbacks and never see the transport; the returned function
   * removes every listener.
   */
  function bindDrag(element, handlers) {
    var pointer = typeof window !== "undefined" && typeof window.PointerEvent === "function";
    var active = false;
    function start(event) {
      if (active) return;
      active = true;
      var point = pointOf(event);
      if (handlers.start(point, event) === false) { active = false; return; }
      if (pointer && typeof element.setPointerCapture === "function" && event.pointerId !== undefined) {
        try { element.setPointerCapture(event.pointerId); } catch (error) {}
      }
    }
    function move(event) {
      if (!active) return;
      handlers.move(pointOf(event), event);
    }
    function end(event) {
      if (!active) return;
      active = false;
      handlers.end(pointOf(event), event);
    }
    var types = pointer
      ? ["pointerdown", "pointermove", "pointerup", "pointercancel"]
      : ["touchstart", "touchmove", "touchend", "touchcancel"];
    element.addEventListener(types[0], start, { passive: false });
    element.addEventListener(types[1], move, { passive: false });
    element.addEventListener(types[2], end, { passive: true });
    element.addEventListener(types[3], end, { passive: true });
    return function () {
      element.removeEventListener(types[0], start);
      element.removeEventListener(types[1], move);
      element.removeEventListener(types[2], end);
      element.removeEventListener(types[3], end);
    };
  }
  function clamp(value, min, max) {
    if (value < min) return min;
    if (value > max) return max;
    return value;
  }
  function checkedValue(element) {
    if (element.__qchatInput) return element.__qchatInput.checked === true;
    return boolAttr(element, "checked", false);
  }
  function namedValue(element) {
    if (element.__qchatValue !== undefined) return element.__qchatValue;
    if (element.__qchatInput) return element.__qchatInput.value;
    if (element.__qchatChecked !== undefined) return element.__qchatChecked;
    return element.getAttribute("value") || "";
  }
  /**
   * A network or inline media URL. The view CSP allows media only from the
   * package origin, and the native host refuses every non-package request, so
   * such a source can only fail; refusing it with a typed error is better than
   * a blank player.
   */
  function remoteMedia(value) {
    var lower = value.toLowerCase();
    return value.indexOf("//") === 0 || lower.indexOf("http://") === 0 ||
      lower.indexOf("https://") === 0 || lower.indexOf("data:") === 0;
  }

  var TEXTAREA_CSS = ":host{display:block}" +
    "textarea{display:block;width:100%;box-sizing:border-box;min-height:72px;padding:8px 10px;" +
    "border:1px solid rgba(0,0,0,.14);border-radius:6px;background:transparent;color:inherit;" +
    "font:inherit;resize:none;outline:none}" +
    "textarea:focus{border-color:var(--qchat-primary,#3b82f6)}" +
    "textarea[disabled]{opacity:.5}";
  var Textarea = base(
    ["value", "placeholder", "placeholder-style", "placeholder-class", "name", "disabled", "maxlength",
      "auto-height", "fixed", "show-confirm-bar", "cursor-spacing", "disable-default-padding",
      "confirm-type", "selection-start", "selection-end"],
    TEXTAREA_CSS,
    function (root) {
      root.innerHTML = "<textarea part=\"textarea\"></textarea>";
      var area = root.querySelector("textarea");
      var self = this;
      area.addEventListener("input", function () {
        if (boolAttr(self, "auto-height", false)) {
          area.style.height = "auto";
          area.style.height = String(area.scrollHeight) + "px";
        }
        emit(self, "input", { value: area.value, cursor: area.selectionStart || 0, keyCode: 0 });
      });
      area.addEventListener("focus", function () { emit(self, "focus", { value: area.value, height: 0 }); });
      area.addEventListener("blur", function () { emit(self, "blur", { value: area.value }); });
      area.addEventListener("keydown", function (event) {
        if (event.key === "Enter" && !event.shiftKey) emit(self, "confirm", { value: area.value });
      });
      this.__qchatInput = area;
    },
    function () {
      var area = this.__qchatInput;
      if (!area) return;
      var value = this.getAttribute("value");
      if (value !== null && area.value !== value) area.value = value;
      var placeholder = this.getAttribute("placeholder");
      if (placeholder !== null) area.placeholder = placeholder;
      area.disabled = boolAttr(this, "disabled", false);
      var maxlength = this.getAttribute("maxlength");
      if (maxlength !== null) area.maxLength = Number(maxlength) || 140;
      area.name = this.getAttribute("name") || "";
      area.setAttribute("enterkeyhint", this.getAttribute("confirm-type") || "enter");
      var hints = ["placeholder-style", "placeholder-class", "show-confirm-bar", "cursor-spacing",
        "disable-default-padding"];
      for (var hintIndex = 0; hintIndex < hints.length; hintIndex += 1) {
        var hint = hints[hintIndex];
        if (this.hasAttribute(hint)) area.setAttribute("data-" + hint, this.getAttribute(hint) || "");
        else area.removeAttribute("data-" + hint);
      }
      var start = this.getAttribute("selection-start");
      var end = this.getAttribute("selection-end");
      if (start !== null && typeof area.setSelectionRange === "function") {
        area.setSelectionRange(Number(start) || 0, end === null ? Number(start) || 0 : Number(end) || 0);
      }
    }
  );

  var CHOICE_CSS = ":host{display:inline-flex;align-items:center;gap:6px;cursor:pointer;vertical-align:middle}" +
    "input{width:18px;height:18px;margin:0;accent-color:var(--qchat-primary,#3b82f6)}" +
    ":host([disabled]){opacity:.5;cursor:not-allowed}";
  var Checkbox = base(
    ["value", "checked", "disabled", "color"],
    CHOICE_CSS,
    function (root) {
      root.innerHTML = "<input type=\"checkbox\" part=\"checkbox\" /><slot></slot>";
      var input = root.querySelector("input");
      var self = this;
      input.addEventListener("change", function () {
        self.__qchatChecked = input.checked;
        emit(self, "change", { value: input.checked });
      });
      this.__qchatInput = input;
      this.__qchatActivate = function () {
        if (boolAttr(self, "disabled", false)) return;
        input.checked = !input.checked;
        self.__qchatChecked = input.checked;
        emit(self, "change", { value: input.checked });
      };
    },
    function () {
      var input = this.__qchatInput;
      if (!input) return;
      input.checked = boolAttr(this, "checked", false);
      this.__qchatChecked = input.checked;
      input.value = this.getAttribute("value") || "on";
      input.disabled = boolAttr(this, "disabled", false);
      var color = this.getAttribute("color");
      if (color) input.style.accentColor = color;
    }
  );

  var CHECKBOX_GROUP_CSS = ":host{display:block}";
  var CheckboxGroup = base(
    ["name"],
    CHECKBOX_GROUP_CSS,
    function (root) {
      root.innerHTML = "<slot></slot>";
      var self = this;
      this.addEventListener("change", function () {
        if (self.__qchatGrouping) return;
        var nodes = self.querySelectorAll("wx-checkbox");
        var values = [];
        for (var index = 0; index < nodes.length; index += 1) {
          if (checkedValue(nodes[index])) values.push(nodes[index].getAttribute("value") || "on");
        }
        self.__qchatValue = values;
        self.__qchatGrouping = true;
        emit(self, "change", { value: values });
        self.__qchatGrouping = false;
      });
    },
    null
  );

  var Radio = base(
    ["value", "checked", "disabled", "color"],
    CHOICE_CSS,
    function (root) {
      root.innerHTML = "<input type=\"radio\" part=\"radio\" /><slot></slot>";
      var input = root.querySelector("input");
      var self = this;
      input.addEventListener("change", function () {
        self.__qchatChecked = input.checked;
        emit(self, "change", { value: input.checked });
      });
      this.__qchatInput = input;
      this.__qchatActivate = function () {
        if (boolAttr(self, "disabled", false)) return;
        input.checked = true;
        self.__qchatChecked = true;
        emit(self, "change", { value: true });
      };
    },
    function () {
      var input = this.__qchatInput;
      if (!input) return;
      input.checked = boolAttr(this, "checked", false);
      this.__qchatChecked = input.checked;
      input.value = this.getAttribute("value") || "on";
      input.disabled = boolAttr(this, "disabled", false);
      var color = this.getAttribute("color");
      if (color) input.style.accentColor = color;
    }
  );

  var RadioGroup = base(
    ["name"],
    ":host{display:block}",
    function (root) {
      root.innerHTML = "<slot></slot>";
      var self = this;
      this.addEventListener("change", function () {
        if (self.__qchatGrouping) return;
        var nodes = self.querySelectorAll("wx-radio");
        var selected = "";
        for (var index = 0; index < nodes.length; index += 1) {
          if (checkedValue(nodes[index])) {
            selected = nodes[index].getAttribute("value") || "on";
            break;
          }
        }
        for (var reset = 0; reset < nodes.length; reset += 1) {
          var node = nodes[reset];
          var own = node.getAttribute("value") || "on";
          if (node.__qchatInput && own !== selected) node.__qchatInput.checked = false;
          if (own !== selected) node.__qchatChecked = false;
        }
        self.__qchatValue = selected;
        self.__qchatGrouping = true;
        emit(self, "change", { value: selected });
        self.__qchatGrouping = false;
      });
    },
    null
  );

  var SWITCH_CSS = ":host{display:inline-block}" +
    "button{position:relative;width:48px;height:28px;padding:0;border:0;border-radius:14px;" +
    "background:rgba(0,0,0,.18);cursor:pointer;transition:background .2s;vertical-align:middle}" +
    "button .knob{position:absolute;top:2px;left:2px;width:24px;height:24px;border-radius:50%;" +
    "background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:transform .2s}" +
    "button[data-checked=true]{background:var(--qchat-primary,#3b82f6)}" +
    "button[data-checked=true] .knob{transform:translateX(20px)}" +
    "button[disabled]{opacity:.5;cursor:not-allowed}";
  var Switch = base(
    ["checked", "disabled", "type", "color"],
    SWITCH_CSS,
    function (root) {
      root.innerHTML = "<button type=\"button\" role=\"switch\" part=\"switch\" aria-checked=\"false\"><span class=\"knob\"></span></button>";
      var button = root.querySelector("button");
      var self = this;
      function toggle() {
        if (boolAttr(self, "disabled", false)) return;
        var next = !self.__qchatChecked;
        self.__qchatChecked = next;
        button.dataset.checked = String(next);
        button.setAttribute("aria-checked", String(next));
        emit(self, "change", { value: next });
      }
      button.addEventListener("click", toggle);
      this.__qchatSwitch = button;
      this.__qchatActivate = toggle;
    },
    function () {
      var button = this.__qchatSwitch;
      if (!button) return;
      var checked = boolAttr(this, "checked", false);
      this.__qchatChecked = checked;
      button.dataset.checked = String(checked);
      button.dataset.type = this.getAttribute("type") || "switch";
      button.setAttribute("aria-checked", String(checked));
      button.disabled = boolAttr(this, "disabled", false);
      var color = this.getAttribute("color");
      if (color) button.style.background = color;
    }
  );

  var SLIDER_CSS = ":host{display:flex;align-items:center;gap:8px}" +
    "input{display:block;flex:1;width:100%;margin:0;accent-color:var(--qchat-primary,#3b82f6)}" +
    "input[disabled]{opacity:.5}" +
    ".value{font-size:14px;color:inherit;white-space:nowrap}";
  var Slider = base(
    ["value", "min", "max", "step", "disabled", "activeColor", "backgroundColor", "block-size",
      "block-color", "show-value"],
    SLIDER_CSS,
    function (root) {
      root.innerHTML = "<input type=\"range\" part=\"slider\" /><span class=\"value\" part=\"value\"></span>";
      var input = root.querySelector("input");
      var self = this;
      input.addEventListener("input", function () { emit(self, "changing", { value: Number(input.value) }); });
      input.addEventListener("change", function () {
        self.__qchatValue = Number(input.value);
        emit(self, "change", { value: Number(input.value) });
      });
      this.__qchatInput = input;
      this.__qchatSliderValue = root.querySelector(".value");
    },
    function () {
      var input = this.__qchatInput;
      if (!input) return;
      input.min = String(numberAttr(this, "min", 0));
      input.max = String(numberAttr(this, "max", 100));
      input.step = String(numberAttr(this, "step", 1));
      var value = numberAttr(this, "value", 0);
      input.value = String(value);
      this.__qchatValue = value;
      input.disabled = boolAttr(this, "disabled", false);
      var active = this.getAttribute("activeColor");
      if (active) input.style.accentColor = active;
      var background = this.getAttribute("backgroundColor");
      if (background) input.style.background = background;
      var block = this.getAttribute("block-color");
      if (block && input.style.setProperty) input.style.setProperty("--qchat-block-color", block);
      var label = this.__qchatSliderValue;
      if (label) {
        label.textContent = String(value);
        label.style.display = boolAttr(this, "show-value", false) ? "inline-block" : "none";
      }
    }
  );

  var PICKER_CSS = ":host{display:block}" +
    "select,input{display:block;width:100%;box-sizing:border-box;padding:8px 10px;" +
    "border:1px solid rgba(0,0,0,.14);border-radius:6px;background:transparent;color:inherit;font:inherit}" +
    "[disabled]{opacity:.5}";
  var Picker = base(
    ["mode", "range", "range-key", "value", "start", "end", "disabled", "fields", "custom-item"],
    PICKER_CSS,
    function (root) {
      root.innerHTML = "<select part=\"select\"></select><input part=\"date\" type=\"date\" />";
      var select = root.querySelector("select");
      var date = root.querySelector("input");
      var self = this;
      function mode() { return self.getAttribute("mode") || "selector"; }
      select.addEventListener("change", function () {
        if (mode() === "multiSelector") {
          var picked = [];
          for (var index = 0; index < select.options.length; index += 1) {
            if (select.options[index].selected) picked.push(index);
          }
          self.__qchatValue = picked;
          emit(self, "change", { value: picked });
          return;
        }
        var value = Number(select.value);
        self.__qchatValue = value;
        emit(self, "change", { value: value });
      });
      date.addEventListener("change", function () {
        self.__qchatValue = date.value;
        emit(self, "change", { value: date.value });
      });
      this.__qchatSelect = select;
      this.__qchatDate = date;
    },
    function () {
      var select = this.__qchatSelect;
      var date = this.__qchatDate;
      if (!select || !date) return;
      var mode = this.getAttribute("mode") || "selector";
      var isDate = mode === "date" || mode === "time" || mode === "datetime";
      select.hidden = isDate;
      date.hidden = !isDate;
      select.disabled = boolAttr(this, "disabled", false);
      date.disabled = boolAttr(this, "disabled", false);
      var fields = this.getAttribute("fields");
      if (fields) date.setAttribute("data-fields", fields);
      else date.removeAttribute("data-fields");
      var customItem = this.getAttribute("custom-item");
      if (customItem) select.dataset.customItem = customItem;
      else delete select.dataset.customItem;
      if (isDate) {
        date.type = mode === "time" ? "time" : mode === "datetime" ? "datetime-local" : "date";
        var start = this.getAttribute("start");
        if (start !== null) date.min = start;
        var end = this.getAttribute("end");
        if (end !== null) date.max = end;
        var current = this.getAttribute("value");
        if (current !== null) date.value = current;
        return;
      }
      var range = jsonAttr(this, "range", []);
      if (!Array.isArray(range)) range = [];
      if (mode === "multiSelector" && range.length > 0 && Array.isArray(range[0])) range = range[0];
      var rangeKey = this.getAttribute("range-key");
      clearChildren(select);
      select.multiple = mode === "multiSelector";
      for (var index = 0; index < range.length; index += 1) {
        var option = document.createElement("option");
        var entry = range[index];
        var label = entry;
        if (rangeKey && entry && typeof entry === "object") label = entry[rangeKey];
        option.value = String(index);
        option.textContent = String(label === undefined || label === null ? "" : label);
        select.appendChild(option);
      }
      var value = numberAttr(this, "value", 0);
      select.value = String(value);
      this.__qchatValue = mode === "multiSelector" ? [value] : value;
    }
  );

  var LABEL_CSS = ":host{display:inline}label{display:inline;cursor:pointer}";
  var Label = base(
    ["for"],
    LABEL_CSS,
    function (root) {
      root.innerHTML = "<label part=\"label\"><slot></slot></label>";
      var self = this;
      root.querySelector("label").addEventListener("click", function () {
        var id = self.getAttribute("for");
        if (!id) return;
        var target = null;
        try { target = document.getElementById(id); } catch (error) { target = null; }
        if (!target) return;
        // The control may be a custom element with a real input inside its
        // shadow root; activate it, or fall back to focusing the host.
        if (typeof target.__qchatActivate === "function") target.__qchatActivate();
        else if (target.__qchatInput && typeof target.__qchatInput.focus === "function") target.__qchatInput.focus();
        else if (typeof target.focus === "function") target.focus();
      });
    },
    null
  );

  var PICKER_COLUMN_CSS = ":host{display:block;flex:1;height:100%;overflow-y:auto;overflow-x:hidden;" +
    "scroll-snap-type:y mandatory;scrollbar-width:none;box-sizing:border-box;" +
    "padding:calc((var(--qchat-picker-height,200px) - var(--qchat-picker-item,34px)) / 2) 0}" +
    ":host::-webkit-scrollbar{display:none}" +
    "::slotted(*){scroll-snap-align:center}";
  var PickerViewColumn = base(
    [],
    PICKER_COLUMN_CSS,
    function (root) { root.innerHTML = "<slot></slot>"; },
    null
  );

  var PICKER_VIEW_CSS = ":host{display:flex;position:relative;height:200px;overflow:hidden}" +
    ".indicator{position:absolute;left:0;right:0;top:50%;height:34px;margin-top:-17px;" +
    "border-top:1px solid rgba(0,0,0,.12);border-bottom:1px solid rgba(0,0,0,.12);" +
    "pointer-events:none;z-index:1}";
  var PickerView = base(
    ["value", "indicator-style", "indicator-class", "mask-style", "mask-class", "immediate-change"],
    PICKER_VIEW_CSS,
    function (root) {
      root.innerHTML = "<div class=\"indicator\" part=\"indicator\"></div><slot></slot>";
      this.__qchatIndicator = root.querySelector(".indicator");
      var self = this;

      function columns() { return self.querySelectorAll("wx-picker-view-column"); }
      function currentValues() {
        var nodes = columns();
        var values = [];
        for (var index = 0; index < nodes.length; index += 1) {
          var height = nodes[index].__qchatItemHeight || 34;
          values.push(Math.max(0, Math.round(nodes[index].scrollTop / height)));
        }
        return values;
      }
      function reportChange() {
        var values = currentValues();
        var key = values.join(",");
        if (key === self.__qchatValueKey) return;
        self.__qchatValueKey = key;
        self.__qchatValue = values;
        emit(self, "change", { value: values });
      }
      this.__qchatReportChange = reportChange;
      this.__qchatOnScroll = function (event) {
        if (self.__qchatApplying) return;
        if (boolAttr(self, "immediate-change", false)) {
          reportChange();
          return;
        }
        clearTimeout(self.__qchatScrollTimer);
        self.__qchatScrollTimer = setTimeout(function () {
          reportChange();
          emit(self, "pickend", { value: currentValues() });
        }, 100);
      };
      this.__qchatOnPickStart = function () { emit(self, "pickstart", { value: currentValues() }); };
      this.__qchatOnPickEnd = function () {
        clearTimeout(self.__qchatScrollTimer);
        reportChange();
        emit(self, "pickend", { value: currentValues() });
      };
    },
    function () {
      var indicator = this.__qchatIndicator;
      if (!indicator) return;
      var style = this.getAttribute("indicator-style") || "";
      var match = /height\s*:\s*([0-9.]+)px/.exec(style);
      var itemHeight = match ? Number(match[1]) : 34;
      indicator.style.height = itemHeight + "px";
      indicator.style.marginTop = (-itemHeight / 2) + "px";
      if (this.style.setProperty) {
        this.style.setProperty("--qchat-picker-item", itemHeight + "px");
        var measured = this.clientHeight;
        this.style.setProperty("--qchat-picker-height", (measured > 0 ? measured : 200) + "px");
      }
      var nodes = this.querySelectorAll("wx-picker-view-column");
      for (var index = 0; index < nodes.length; index += 1) {
        var column = nodes[index];
        column.__qchatPickIndex = index;
        column.__qchatItemHeight = itemHeight;
        if (!column.__qchatPickBound) {
          column.__qchatPickBound = true;
          column.addEventListener("scroll", this.__qchatOnScroll);
          column.addEventListener("touchstart", this.__qchatOnPickStart, { passive: true });
          column.addEventListener("touchend", this.__qchatOnPickEnd, { passive: true });
        }
      }
      var raw = this.getAttribute("value");
      if (raw !== null && raw !== this.__qchatValueSource) {
        this.__qchatValueSource = raw;
        var values = jsonAttr(this, "value", []);
        if (!Array.isArray(values)) values = [];
        this.__qchatApplying = true;
        for (var valueIndex = 0; valueIndex < nodes.length; valueIndex += 1) {
          var target = Number(values[valueIndex]) || 0;
          nodes[valueIndex].scrollTop = target * itemHeight;
        }
        this.__qchatApplying = false;
        this.__qchatValueKey = values.join(",");
        this.__qchatValue = values;
      }
    }
  );

  var EDITOR_CSS = ":host{display:block}" +
    ".editor{min-height:1.5em;outline:none;word-break:break-word;white-space:pre-wrap}" +
    ".editor[data-placeholder]:empty::before{content:attr(data-placeholder);color:#9ca3af;" +
    "pointer-events:none}" +
    ".editor[contenteditable=false]{opacity:.6}";
  var Editor = base(
    ["placeholder", "read-only", "show-img-size", "show-img-toolbar", "show-img-resize", "focus",
      "maxlength", "auto-height", "fixed", "show-confirm-bar", "cursor-spacing",
      "disable-default-padding"],
    EDITOR_CSS,
    function (root) {
      root.innerHTML = "<div class=\"editor\" part=\"editor\" contenteditable=\"true\"></div>";
      var editor = root.querySelector(".editor");
      var self = this;
      editor.addEventListener("input", function () {
        var maxlength = numberAttr(self, "maxlength", -1);
        if (maxlength >= 0 && editor.textContent.length > maxlength) {
          editor.textContent = editor.textContent.slice(0, maxlength);
        }
        emit(self, "input", {
          html: editor.innerHTML,
          text: editor.textContent,
          delta: {},
          isComposing: false,
        });
      });
      editor.addEventListener("focus", function () { emit(self, "statuschange", { name: "focus", value: true }); });
      editor.addEventListener("blur", function () { emit(self, "statuschange", { name: "blur", value: false }); });
      this.__qchatEditor = editor;
      var ready = this;
      setTimeout(function () { emit(ready, "ready", {}); }, 0);
    },
    function () {
      var editor = this.__qchatEditor;
      if (!editor) return;
      var placeholder = this.getAttribute("placeholder");
      if (placeholder !== null) editor.setAttribute("data-placeholder", placeholder);
      else editor.removeAttribute("data-placeholder");
      editor.setAttribute("contenteditable", boolAttr(this, "read-only", false) ? "false" : "true");
      editor.style.height = boolAttr(this, "auto-height", false) ? "auto" : "";
      var hints = ["show-img-size", "show-img-toolbar", "show-img-resize", "show-confirm-bar",
        "cursor-spacing", "disable-default-padding", "fixed"];
      for (var index = 0; index < hints.length; index += 1) {
        var hint = hints[index];
        if (this.hasAttribute(hint)) editor.setAttribute("data-" + hint, this.getAttribute(hint) || "");
        else editor.removeAttribute("data-" + hint);
      }
      if (boolAttr(this, "focus", false) && typeof editor.focus === "function") editor.focus();
    }
  );

  var FORM_CSS = ":host{display:block}form{display:block;margin:0}";
  var Form = base(
    ["report-submit"],
    FORM_CSS,
    function (root) {
      root.innerHTML = "<form part=\"form\"><slot></slot></form>";
      var self = this;
      function collect() {
        var values = {};
        var tags = ["wx-input", "wx-textarea", "wx-switch", "wx-slider", "wx-checkbox-group", "wx-radio-group", "wx-picker"];
        for (var tagIndex = 0; tagIndex < tags.length; tagIndex += 1) {
          var nodes = self.querySelectorAll(tags[tagIndex]);
          for (var index = 0; index < nodes.length; index += 1) {
            var node = nodes[index];
            var name = node.getAttribute("name");
            if (name) values[name] = namedValue(node);
          }
        }
        return values;
      }
      this.addEventListener("formsubmit", function () {
        self.__qchatGrouping = true;
        emit(self, "submit", { value: collect() });
        self.__qchatGrouping = false;
      });
      this.addEventListener("formreset", function () {
        var tags = ["wx-input", "wx-textarea", "wx-switch", "wx-slider", "wx-checkbox-group", "wx-radio-group", "wx-picker"];
        for (var tagIndex = 0; tagIndex < tags.length; tagIndex += 1) {
          var nodes = self.querySelectorAll(tags[tagIndex]);
          for (var index = 0; index < nodes.length; index += 1) {
            if (typeof nodes[index].__qchatReset === "function") nodes[index].__qchatReset();
          }
        }
        emit(self, "reset", {});
      });
      this.__qchatForm = root.querySelector("form");
    },
    null
  );

  // ---------------------------------------------------------------------------
  // rich-text
  // ---------------------------------------------------------------------------

  // The subset WeChat documents for rich-text. Anything else keeps its text but
  // loses its markup, which is what WeChat does instead of rendering a tag it
  // does not know.
  var RICH_TAGS = {
    a: true, abbr: true, b: true, blockquote: true, br: true, code: true, col: true,
    colgroup: true, dd: true, del: true, div: true, dl: true, dt: true, em: true,
    fieldset: true, h1: true, h2: true, h3: true, h4: true, h5: true, h6: true,
    hr: true, i: true, img: true, ins: true, label: true, legend: true, li: true,
    ol: true, p: true, q: true, span: true, strong: true, sub: true, sup: true,
    table: true, tbody: true, td: true, tfoot: true, th: true, thead: true, tr: true,
    ul: true,
  };
  var RICH_ATTRS = {
    class: true, style: true, src: true, alt: true, width: true, height: true,
    href: true, colspan: true, rowspan: true, span: true, start: true, type: true,
    align: true, valign: true, color: true, size: true, face: true, title: true,
  };
  var RICH_BLOCKED = /<\s*(script|style|iframe|object|embed|link|meta|base|form|input|textarea|select|button)\b[\s\S]*?<\s*\/\s*\1\s*>/gi;
  var RICH_BLOCKED_EMPTY = /<\s*(script|style|iframe|object|embed|link|meta|base|form|input|textarea|select|button)\b[^>]*\/?>/gi;
  var RICH_EVENT_ATTR = /\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

  function richSafeStyle(value) {
    var lower = String(value).toLowerCase();
    if (lower.indexOf("expression") >= 0) return null;
    if (lower.indexOf("javascript:") >= 0) return null;
    if (lower.indexOf("vbscript:") >= 0) return null;
    if (lower.indexOf("@import") >= 0) return null;
    return value;
  }
  function richSafeUrl(value) {
    var compact = String(value).replace(/[\s\u0000-\u001f]+/g, "").toLowerCase();
    if (compact.indexOf("javascript:") === 0) return null;
    if (compact.indexOf("vbscript:") === 0) return null;
    if (compact.indexOf("data:text/html") === 0) return null;
    return value;
  }
  function richCopy(from, to) {
    var names;
    for (var index = 0; index < from.childNodes.length; index += 1) {
      var node = from.childNodes[index];
      if (node.nodeValue !== null) {
        to.appendChild(document.createTextNode(node.nodeValue));
        continue;
      }
      var tag = String(node.tagName).toLowerCase();
      if (!RICH_TAGS[tag]) {
        // Unknown tag: keep its children, drop the tag itself.
        richCopy(node, to);
        continue;
      }
      var element = document.createElement(tag);
      names = node.getAttributeNames();
      for (var a = 0; a < names.length; a += 1) {
        var name = String(names[a]).toLowerCase();
        if (!RICH_ATTRS[name]) continue;
        var value = node.getAttribute(name);
        if (value === null) continue;
        if (name === "style") {
          var style = richSafeStyle(value);
          if (style !== null) element.setAttribute("style", style);
        } else if (name === "href" || name === "src") {
          var url = richSafeUrl(value);
          if (url !== null) element.setAttribute(name, url);
        } else {
          element.setAttribute(name, value);
        }
      }
      richCopy(node, element);
      to.appendChild(element);
    }
  }
  function richHtml(html) {
    var source = String(html);
    source = source.replace(/<!--[\s\S]*?-->/g, "");
    source = source.replace(RICH_BLOCKED, "");
    source = source.replace(RICH_BLOCKED_EMPTY, "");
    source = source.replace(RICH_EVENT_ATTR, "");
    var holder = document.createElement("div");
    holder.innerHTML = source;
    var output = document.createElement("div");
    richCopy(holder, output);
    return output;
  }
  function richNodes(target, nodes) {
    if (nodes === null || nodes === undefined) return;
    if (typeof nodes === "string") {
      var trimmed = nodes.replace(/^\s+/, "");
      var parsed = null;
      if (trimmed.charAt(0) === "[" || trimmed.charAt(0) === "{") {
        try { parsed = JSON.parse(trimmed); } catch (error) { parsed = null; }
      }
      if (parsed !== null && typeof parsed === "object") { richNodes(target, parsed); return; }
      var html = richHtml(nodes);
      var children = html.childNodes.slice();
      for (var childIndex = 0; childIndex < children.length; childIndex += 1) {
        target.appendChild(children[childIndex]);
      }
      return;
    }
    if (Array.isArray(nodes)) {
      for (var index = 0; index < nodes.length; index += 1) richNodes(target, nodes[index]);
      return;
    }
    if (typeof nodes !== "object") {
      target.appendChild(document.createTextNode(String(nodes)));
      return;
    }
    if (nodes.text !== undefined && !nodes.name) {
      target.appendChild(document.createTextNode(String(nodes.text)));
      return;
    }
    var tag = String(nodes.name || "span").toLowerCase();
    if (!RICH_TAGS[tag]) { richNodes(target, nodes.children); return; }
    var element = document.createElement(tag);
    var attrs = nodes.attrs || {};
    for (var key in attrs) {
      if (!Object.prototype.hasOwnProperty.call(attrs, key)) continue;
      var name = String(key).toLowerCase();
      if (!RICH_ATTRS[name]) continue;
      var value = String(attrs[key]);
      if (name === "style") {
        var style = richSafeStyle(value);
        if (style !== null) element.setAttribute("style", style);
      } else if (name === "href" || name === "src") {
        var url = richSafeUrl(value);
        if (url !== null) element.setAttribute(name, url);
      } else {
        element.setAttribute(name, value);
      }
    }
    richNodes(element, nodes.children);
    target.appendChild(element);
  }
  function richSpace(element, space) {
    if (!space) return;
    var walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) {
      var text = node.nodeValue || "";
      if (space === "ensp") text = text.replace(/ /g, "\u2002");
      else if (space === "emsp") text = text.replace(/ /g, "\u2003");
      else if (space === "nbsp") text = text.replace(/ /g, "\u00a0");
      if (text !== node.nodeValue) node.nodeValue = text;
    }
  }

  var RICH_CSS = ":host{display:block;word-break:break-word}" +
    ":host([user-select=\"true\"]){user-select:text;-webkit-user-select:text}" +
    ":host([space]){white-space:pre-wrap}";
  var RichText = base(
    ["nodes", "space", "user-select"],
    RICH_CSS,
    function (root) {
      // The sanitised nodes live in the light DOM so the page's WXSS styles
      // them, exactly as it styles the children of a wx-view.
      root.innerHTML = "<slot></slot>";
    },
    function () {
      var nodes = this.getAttribute("nodes");
      if (nodes === null) return;
      if (nodes !== this.__qchatNodesSource) {
        this.__qchatNodesSource = nodes;
        this.textContent = "";
        richNodes(this, nodes);
      }
      richSpace(this, this.getAttribute("space"));
    }
  );

  // ---------------------------------------------------------------------------
  // progress
  // ---------------------------------------------------------------------------

  var PROGRESS_CSS = ":host{display:block}" +
    ".wrap{display:flex;align-items:center;gap:6px}" +
    ".track{position:relative;flex:1;overflow:hidden;background-color:#e5e7eb;height:6px}" +
    ".bar{position:absolute;left:0;top:0;bottom:0;width:0;background-color:#3b82f6;" +
    "transition:width 30ms linear}" +
    ".bar[data-active=true]{background-image:linear-gradient(45deg,rgba(255,255,255,.28) 25%," +
    "transparent 25%,transparent 50%,rgba(255,255,255,.28) 50%,rgba(255,255,255,.28) 75%," +
    "transparent 75%,transparent);background-size:12px 12px;animation:qchat-progress .8s linear infinite}" +
    ".bar[data-active=true][data-mode=backwards]{animation-direction:reverse}" +
    ".info{font-size:14px;color:#000;white-space:nowrap;line-height:1}" +
    "@keyframes qchat-progress{from{background-position:0 0}to{background-position:12px 0}}";
  var Progress = base(
    ["percent", "show-info", "stroke-width", "border-radius", "font-size", "color", "activeColor",
      "backgroundColor", "active", "active-mode", "duration"],
    PROGRESS_CSS,
    function (root) {
      root.innerHTML = "<div class=\"wrap\"><div class=\"track\" part=\"track\">" +
        "<div class=\"bar\" part=\"bar\"></div></div><div class=\"info\" part=\"info\"></div></div>";
      this.__qchatTrack = root.querySelector(".track");
      this.__qchatBar = root.querySelector(".bar");
      this.__qchatInfo = root.querySelector(".info");
    },
    function () {
      var bar = this.__qchatBar;
      var track = this.__qchatTrack;
      var info = this.__qchatInfo;
      if (!bar || !track || !info) return;
      var percent = numberAttr(this, "percent", 0);
      if (percent < 0) percent = 0;
      if (percent > 100) percent = 100;
      var duration = numberAttr(this, "duration", 30);
      var stroke = numberAttr(this, "stroke-width", 6);
      var radius = numberAttr(this, "border-radius", 0);
      var fontSize = numberAttr(this, "font-size", 16);
      var showInfo = boolAttr(this, "show-info", false);
      var activeColor = this.getAttribute("activeColor");
      var background = this.getAttribute("backgroundColor");
      var color = this.getAttribute("color");
      track.style.height = stroke + "px";
      track.style.borderRadius = radius + "px";
      if (background) track.style.backgroundColor = background;
      bar.style.borderRadius = radius + "px";
      bar.style.transition = "width " + duration + "ms linear";
      if (activeColor) bar.style.backgroundColor = activeColor;
      bar.dataset.active = String(boolAttr(this, "active", false));
      bar.dataset.mode = this.getAttribute("active-mode") || "backwards";
      info.style.display = showInfo ? "block" : "none";
      info.style.fontSize = fontSize + "px";
      if (color) info.style.color = color;
      info.textContent = Math.round(percent) + "%";
      bar.style.width = percent + "%";
      if (this.__qchatPercent !== percent) {
        this.__qchatPercent = percent;
        var self = this;
        clearTimeout(this.__qchatActiveTimer);
        this.__qchatActiveTimer = setTimeout(function () {
          emit(self, "activeend", {});
        }, duration);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // icon
  // ---------------------------------------------------------------------------

  var ICON_ART = {
    success: "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M7 12.5l3.2 3.2L17 9\"/>",
    success_no_circle: "<path d=\"M4 12.5l5 5L20 6.5\"/>",
    info: "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 11v6\"/><path d=\"M12 7.5v.5\"/>",
    warn: "<path d=\"M12 3L2.5 20h19z\"/><path d=\"M12 9v5\"/><path d=\"M12 17v.5\"/>",
    waiting: "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 7v5l3 2\"/>",
    cancel: "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M8.5 8.5l7 7\"/><path d=\"M15.5 8.5l-7 7\"/>",
    download: "<path d=\"M12 3v12\"/><path d=\"M7 10l5 5 5-5\"/><path d=\"M4 20h16\"/>",
    search: "<circle cx=\"10.5\" cy=\"10.5\" r=\"6.5\"/><path d=\"M15.5 15.5L21 21\"/>",
    clear: "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M9 9l6 6\"/><path d=\"M15 9l-6 6\"/>",
  };
  var ICON_CSS = ":host{display:inline-block;line-height:0;vertical-align:middle}" +
    "svg{display:block;width:23px;height:23px;fill:none;stroke:currentColor;stroke-width:2;" +
    "stroke-linecap:round;stroke-linejoin:round}";
  var Icon = base(
    ["type", "size", "color"],
    ICON_CSS,
    function (root) {
      root.innerHTML = "<svg viewBox=\"0 0 24 24\" part=\"icon\" aria-hidden=\"true\"></svg>";
      this.__qchatIcon = root.querySelector("svg");
    },
    function () {
      var svg = this.__qchatIcon;
      if (!svg) return;
      var type = this.getAttribute("type") || "";
      var art = ICON_ART[type];
      svg.innerHTML = art ? art : "";
      var size = numberAttr(this, "size", 23);
      var color = this.getAttribute("color");
      svg.style.width = size + "px";
      svg.style.height = size + "px";
      svg.style.color = color || "currentColor";
    }
  );

  // ---------------------------------------------------------------------------
  // open-data
  // ---------------------------------------------------------------------------

  var OPEN_DATA_CSS = ":host{display:inline-block;vertical-align:middle}" +
    ".text{display:inline}" +
    ".avatar{display:none;width:40px;height:40px;overflow:hidden;border-radius:4px;" +
    "background-color:#e5e7eb;vertical-align:middle}" +
    ".avatar img,.avatar svg{display:block;width:100%;height:100%}" +
    ".avatar img{object-fit:cover}";
  var OpenData = base(
    ["type", "lang", "default-text", "default-avatar"],
    OPEN_DATA_CSS,
    function (root) {
      root.innerHTML = "<span class=\"text\" part=\"text\"></span>" +
        "<span class=\"avatar\" part=\"avatar\"><img alt=\"\" />" +
        "<svg viewBox=\"0 0 40 40\" aria-hidden=\"true\">" +
        "<circle cx=\"20\" cy=\"14\" r=\"7\" fill=\"#9ca3af\"/>" +
        "<path d=\"M6 36c0-8 6.5-12 14-12s14 4 14 12z\" fill=\"#9ca3af\"/></svg></span>";
      this.__qchatOpenText = root.querySelector(".text");
      this.__qchatOpenAvatar = root.querySelector(".avatar");
      this.__qchatOpenImage = root.querySelector("img");
      this.__qchatOpenSilhouette = root.querySelector("svg");
    },
    function () {
      var text = this.__qchatOpenText;
      var avatar = this.__qchatOpenAvatar;
      var image = this.__qchatOpenImage;
      var silhouette = this.__qchatOpenSilhouette;
      if (!text || !avatar || !image || !silhouette) return;
      var type = this.getAttribute("type") || "userNickName";
      var lang = this.getAttribute("lang") || "zh_CN";
      var english = lang.indexOf("en") === 0;
      var isAvatar = type === "userAvatarUrl";
      var fallback = this.getAttribute("default-text");
      if (!isAvatar) {
        if (fallback === null) {
          if (type === "userNickName") fallback = english ? "WeChat User" : "\u5fae\u4fe1\u7528\u6237";
          else if (type === "userGender") fallback = english ? "Unknown" : "\u672a\u77e5";
          else fallback = "";
        }
        text.textContent = fallback;
      }
      text.style.display = isAvatar ? "none" : "inline";
      avatar.style.display = isAvatar ? "inline-block" : "none";
      var source = this.getAttribute("default-avatar");
      if (source) {
        image.setAttribute("src", source);
        image.style.display = "block";
        silhouette.style.display = "none";
      } else {
        image.removeAttribute("src");
        image.style.display = "none";
        silhouette.style.display = "block";
      }
    }
  );

  var SWIPER_CSS = ":host{display:block;position:relative;overflow:hidden}" +
    ".viewport{position:relative;width:100%;height:100%;overflow:hidden;box-sizing:border-box;" +
    "padding-left:var(--qchat-swiper-prev,0px);padding-right:var(--qchat-swiper-next,0px)}" +
    ".track{display:flex;width:100%;height:100%;will-change:transform}" +
    ".track[data-vertical=true]{flex-direction:column}" +
    "::slotted(wx-swiper-item){display:block;flex:0 0 auto;box-sizing:border-box;" +
    "width:calc(100% / var(--qchat-swiper-count,1));height:100%}" +
    ".track[data-vertical=true] ::slotted(wx-swiper-item){width:100%;" +
    "height:calc(100% / var(--qchat-swiper-count,1))}" +
    "::slotted(wx-swiper-item[hidden]){display:none}" +
    ".dots{position:absolute;left:0;right:0;bottom:6px;display:flex;justify-content:center;gap:6px}" +
    ".dots[data-vertical=true]{left:auto;right:6px;top:0;bottom:0;flex-direction:column;" +
    "justify-content:center}" +
    ".dot{width:6px;height:6px;border-radius:50%;background:rgba(0,0,0,.25)}" +
    ".dot.active{background:#000}";
  var SWIPER_EASING = {
    "default": "ease",
    "linear": "linear",
    "easeInCubic": "cubic-bezier(0.55,0.06,0.68,0.19)",
    "easeOutCubic": "cubic-bezier(0.22,0.61,0.36,1)",
    "easeInOutCubic": "cubic-bezier(0.65,0,0.35,1)"
  };
  var Swiper = base(
    ["indicator-dots", "indicator-color", "indicator-active-color", "autoplay", "current",
      "interval", "duration", "circular", "vertical", "previous-margin", "next-margin",
      "display-multiple-items", "easing-function", "skip-hidden-unit-nodes"],
    SWIPER_CSS,
    function (root) {
      root.innerHTML = "<div class=\"viewport\" part=\"viewport\">" +
        "<div class=\"track\" part=\"track\"><slot></slot></div></div>" +
        "<div class=\"dots\" part=\"dots\"></div>";
      var self = this;
      var state = {
        track: root.querySelector(".track"),
        dots: root.querySelector(".dots"),
        index: 0,
        attrCurrent: 0,
        painted: false,
        source: "",
        timer: null,
        finish: null,
        drag: null,
        dragging: false
      };
      this.__qchatSwiper = state;

      function items() {
        var all = self.querySelectorAll("wx-swiper-item");
        if (!boolAttr(self, "skip-hidden-unit-nodes", false)) return all;
        var visible = [];
        for (var index = 0; index < all.length; index += 1) {
          var node = all[index];
          if (node.hidden === true || node.hasAttribute("hidden")) continue;
          visible.push(node);
        }
        return visible;
      }
      function multiple() {
        return Math.max(1, Math.floor(numberAttr(self, "display-multiple-items", 1)));
      }
      function pages(count) { return Math.max(1, count - multiple() + 1); }
      function duration() { return Math.max(0, numberAttr(self, "duration", 500)); }
      function easing() {
        var name = self.getAttribute("easing-function") || "default";
        return SWIPER_EASING[name] || SWIPER_EASING["default"];
      }
      function wrap(index, count) {
        if (count <= 0) return 0;
        if (boolAttr(self, "circular", false)) {
          if (index < 0) return count - 1;
          if (index >= count) return 0;
        }
        return clamp(index, 0, count - 1);
      }
      function position(delta) {
        var vertical = boolAttr(self, "vertical", false);
        var count = multiple();
        // The track is the viewport width, and one item is 1/count of it, so a
        // page step is 100/count percent of the track.
        var shift = (state.index * 100) / count;
        var base = shift === 0 ? "0%" : "-" + shift + "%";
        if (delta) base = "calc(" + base + " + " + delta + "px)";
        return vertical ? "translateY(" + base + ")" : "translateX(" + base + ")";
      }
      function paint(animate, delta) {
        state.painted = true;
        state.track.style.transition = animate ? "transform " + duration() + "ms " + easing() : "none";
        state.track.style.transform = position(delta);
      }
      function drawDots() {
        var total = pages(items().length);
        clearChildren(state.dots);
        if (!boolAttr(self, "indicator-dots", false)) return;
        var color = self.getAttribute("indicator-color");
        var activeColor = self.getAttribute("indicator-active-color");
        for (var index = 0; index < total; index += 1) {
          var dot = document.createElement("span");
          dot.setAttribute("class", index === state.index ? "dot active" : "dot");
          if (index === state.index && activeColor) dot.style.background = activeColor;
          else if (color) dot.style.background = color;
          dot.dataset.index = String(index);
          state.dots.appendChild(dot);
        }
      }
      function scheduleAutoplay() {
        if (state.timer !== null) {
          clearTimeout(state.timer);
          state.timer = null;
        }
        if (!boolAttr(self, "autoplay", false) || state.dragging) return;
        if (pages(items().length) <= 1) return;
        var interval = Math.max(100, numberAttr(self, "interval", 5000));
        state.timer = setTimeout(function () {
          state.timer = null;
          goTo(state.index + 1, "autoplay");
        }, interval);
      }
      function finishLater(source) {
        if (state.finish !== null) clearTimeout(state.finish);
        state.source = source;
        state.finish = setTimeout(function () {
          state.finish = null;
          emit(self, "animationfinish", { current: state.index, source: source });
        }, duration() + 50);
      }
      function goTo(next, source) {
        var total = pages(items().length);
        if (total <= 1) {
          state.index = 0;
          paint(false, 0);
          drawDots();
          return;
        }
        var target = wrap(next, total);
        if (target === state.index) {
          paint(true, 0);
          scheduleAutoplay();
          return;
        }
        state.index = target;
        paint(true, 0);
        emit(self, "transition", { current: target, source: source });
        drawDots();
        emit(self, "change", { current: target, source: source });
        finishLater(source);
        scheduleAutoplay();
      }
      state.track.addEventListener("transitionend", function () {
        if (state.finish === null) return;
        clearTimeout(state.finish);
        state.finish = null;
        emit(self, "animationfinish", { current: state.index, source: state.source });
      });

      var unbind = bindDrag(this, {
        start: function (point) {
          if (pages(items().length) <= 1) return false;
          state.dragging = true;
          state.drag = { x: point.x, y: point.y, delta: 0 };
          if (state.timer !== null) {
            clearTimeout(state.timer);
            state.timer = null;
          }
          paint(false, 0);
          return true;
        },
        move: function (point) {
          if (!state.dragging || !state.drag) return;
          var vertical = boolAttr(self, "vertical", false);
          var delta = vertical ? point.y - state.drag.y : point.x - state.drag.x;
          state.drag.delta = delta;
          paint(false, delta);
        },
        end: function () {
          if (!state.dragging) return;
          state.dragging = false;
          var delta = state.drag ? state.drag.delta : 0;
          state.drag = null;
          var vertical = boolAttr(self, "vertical", false);
          var size = vertical ? (self.clientHeight || 0) : (self.clientWidth || 0);
          var limit = Math.max(20, size / 5);
          if (delta <= -limit) goTo(state.index + 1, "touch");
          else if (delta >= limit) goTo(state.index - 1, "touch");
          else {
            paint(true, 0);
            scheduleAutoplay();
          }
        }
      });
      this.__qchatCleanup = function () {
        unbind();
        if (state.timer !== null) clearTimeout(state.timer);
        if (state.finish !== null) clearTimeout(state.finish);
      };

      this.__qchatSwiperSync = function () {
        styleVar(self, "--qchat-swiper-count", String(multiple()));
        styleVar(self, "--qchat-swiper-prev", self.getAttribute("previous-margin") || "0px");
        styleVar(self, "--qchat-swiper-next", self.getAttribute("next-margin") || "0px");
        var vertical = boolAttr(self, "vertical", false);
        state.track.dataset.vertical = String(vertical);
        state.dots.dataset.vertical = String(vertical);
        var total = pages(items().length);
        var current = numberAttr(self, "current", 0);
        if (current !== state.attrCurrent) {
          state.attrCurrent = current;
          var target = wrap(current, total);
          var changed = target !== state.index;
          state.index = target;
          paint(true, 0);
          if (changed) emit(self, "change", { current: target, source: "setData" });
        } else if (!state.painted) {
          paint(false, 0);
        }
        var clamped = clamp(state.index, 0, total - 1);
        if (clamped !== state.index) {
          state.index = clamped;
          paint(false, 0);
        }
        drawDots();
        scheduleAutoplay();
      };
    },
    function () {
      if (typeof this.__qchatSwiperSync === "function") this.__qchatSwiperSync();
    }
  );

  var SWIPER_ITEM_CSS = ":host{display:block;flex:0 0 auto;width:100%;height:100%;box-sizing:border-box}";
  var SwiperItem = base(["item-id"], SWIPER_ITEM_CSS, function (root) {
    root.innerHTML = "<slot></slot>";
  }, function () {
    var itemId = this.getAttribute("item-id");
    if (itemId !== null) this.dataset.itemId = itemId;
    else delete this.dataset.itemId;
  });

  var MOVABLE_AREA_CSS = ":host{display:block;position:relative;overflow:hidden}";
  var MovableArea = base(["scale-area"], MOVABLE_AREA_CSS, function (root) {
    root.innerHTML = "<slot></slot>";
  }, function () {
    this.dataset.scaleArea = String(boolAttr(this, "scale-area", false));
  });

  var MOVABLE_VIEW_CSS = ":host{display:block;position:absolute;left:0;top:0;box-sizing:border-box;" +
    "will-change:transform;touch-action:none}";
  var MovableView = base(
    ["direction", "inertia", "out-of-bounds", "x", "y", "damping", "friction", "disabled",
      "scale", "scale-min", "scale-max", "scale-value", "animation"],
    MOVABLE_VIEW_CSS,
    function (root) {
      root.innerHTML = "<slot></slot>";
      var self = this;
      var state = {
        x: 0, y: 0, scale: 1,
        attrX: 0, attrY: 0, attrScale: 1,
        drag: null, pinch: null, painted: false, alive: true
      };
      this.__qchatMovable = state;

      function area() {
        var parent = self.parentElement || self.parentNode;
        var width = parent ? (parent.clientWidth || parent.offsetWidth || 0) : 0;
        var height = parent ? (parent.clientHeight || parent.offsetHeight || 0) : 0;
        var boxWidth = self.offsetWidth || self.clientWidth || 0;
        var boxHeight = self.offsetHeight || self.clientHeight || 0;
        return { maxX: Math.max(0, width - boxWidth), maxY: Math.max(0, height - boxHeight) };
      }
      function direction() { return self.getAttribute("direction") || "none"; }
      function allowsX() { var value = direction(); return value === "all" || value === "horizontal"; }
      function allowsY() { var value = direction(); return value === "all" || value === "vertical"; }
      function damping() { return Math.max(1, numberAttr(self, "damping", 20)); }
      function friction() { return Math.max(1, numberAttr(self, "friction", 2)); }
      function minScale() { return numberAttr(self, "scale-min", 0.5); }
      function maxScale() { return numberAttr(self, "scale-max", 10); }
      function rubber() { return 20 / (20 + damping()); }

      function paint(animate) {
        state.painted = true;
        self.style.transition = animate && boolAttr(self, "animation", true) ? "transform 300ms ease" : "none";
        self.style.transform = "translate3d(" + state.x + "px, " + state.y + "px, 0) scale(" + state.scale + ")";
      }
      function report(source) {
        emit(self, "change", { x: state.x, y: state.y, source: source });
      }
      function setPosition(x, y, animate, source) {
        state.x = x;
        state.y = y;
        paint(animate);
        if (source !== undefined) report(source);
      }
      function distanceOf(touches) {
        var dx = touches[0].clientX - touches[1].clientX;
        var dy = touches[0].clientY - touches[1].clientY;
        return Math.sqrt(dx * dx + dy * dy) || 1;
      }
      function beginPinch(event) {
        if (!event.touches || event.touches.length < 2) return;
        state.pinch = { distance: distanceOf(event.touches), scale: state.scale };
      }
      function movePinch(event) {
        if (!state.pinch || !event.touches || event.touches.length < 2) return;
        var ratio = distanceOf(event.touches) / state.pinch.distance;
        state.scale = clamp(state.pinch.scale * ratio, minScale(), maxScale());
        paint(false);
        emit(self, "scale", { x: state.x, y: state.y, scale: state.scale });
      }
      function glide(vx, vy) {
        if (!boolAttr(self, "inertia", false)) {
          report("");
          return;
        }
        var bounds = area();
        var decay = 1 - Math.min(0.9, friction() / 20);
        var step = function () {
          if (!state.alive) return;
          vx *= decay;
          vy *= decay;
          var nextX = clamp(state.x + vx * 16, 0, bounds.maxX);
          var nextY = clamp(state.y + vy * 16, 0, bounds.maxY);
          setPosition(nextX, nextY, false);
          var hit = nextX <= 0 || nextX >= bounds.maxX || nextY <= 0 || nextY >= bounds.maxY;
          if (hit || (Math.abs(vx) < 0.02 && Math.abs(vy) < 0.02)) {
            report(hit ? "friction" : "");
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }

      var unbind = bindDrag(self, {
        start: function (point, event) {
          if (boolAttr(self, "disabled", false)) return false;
          if (boolAttr(self, "scale", false) && event.touches && event.touches.length === 2) {
            beginPinch(event);
            return true;
          }
          state.drag = {
            x: point.x, y: point.y,
            startX: state.x, startY: state.y,
            vx: 0, vy: 0, lastX: point.x, lastY: point.y, moved: false
          };
          return true;
        },
        move: function (point, event) {
          if (state.pinch) {
            movePinch(event);
            return;
          }
          var drag = state.drag;
          if (!drag) return;
          var dx = point.x - drag.x;
          var dy = point.y - drag.y;
          if (Math.abs(dx) > Math.abs(dy)) emit(self, "htouchmove", { x: point.x, y: point.y });
          else if (Math.abs(dy) > 0) emit(self, "vtouchmove", { x: point.x, y: point.y });
          var bounds = area();
          var nextX = allowsX() ? drag.startX + dx : drag.startX;
          var nextY = allowsY() ? drag.startY + dy : drag.startY;
          var factor = rubber();
          var outside = false;
          if (nextX < 0) {
            nextX = boolAttr(self, "out-of-bounds", false) ? nextX * factor : 0;
            outside = outside || nextX < 0;
          } else if (nextX > bounds.maxX) {
            nextX = boolAttr(self, "out-of-bounds", false) ? bounds.maxX + (nextX - bounds.maxX) * factor : bounds.maxX;
            outside = outside || nextX > bounds.maxX;
          }
          if (nextY < 0) {
            nextY = boolAttr(self, "out-of-bounds", false) ? nextY * factor : 0;
            outside = outside || nextY < 0;
          } else if (nextY > bounds.maxY) {
            nextY = boolAttr(self, "out-of-bounds", false) ? bounds.maxY + (nextY - bounds.maxY) * factor : bounds.maxY;
            outside = outside || nextY > bounds.maxY;
          }
          drag.vx = (point.x - drag.lastX) / 16;
          drag.vy = (point.y - drag.lastY) / 16;
          drag.lastX = point.x;
          drag.lastY = point.y;
          drag.moved = true;
          state.x = nextX;
          state.y = nextY;
          paint(false);
          report(outside ? "touch-out-of-bounds" : "touch");
        },
        end: function () {
          if (state.pinch) {
            state.pinch = null;
            return;
          }
          var drag = state.drag;
          state.drag = null;
          if (!drag) return;
          var bounds = area();
          if (state.x < 0 || state.x > bounds.maxX || state.y < 0 || state.y > bounds.maxY) {
            setPosition(clamp(state.x, 0, bounds.maxX), clamp(state.y, 0, bounds.maxY), true, "out-of-bounds");
            return;
          }
          if (drag.moved) glide(drag.vx, drag.vy);
          else report("");
        }
      });
      this.__qchatCleanup = function () {
        state.alive = false;
        unbind();
      };

      this.__qchatMovableSync = function () {
        var moved = false;
        if (self.hasAttribute("x")) {
          var x = numberAttr(self, "x", 0);
          if (x !== state.attrX) {
            state.attrX = x;
            state.x = x;
            moved = true;
          }
        }
        if (self.hasAttribute("y")) {
          var y = numberAttr(self, "y", 0);
          if (y !== state.attrY) {
            state.attrY = y;
            state.y = y;
            moved = true;
          }
        }
        if (boolAttr(self, "scale", false)) {
          var scaleValue = numberAttr(self, "scale-value", 1);
          if (scaleValue !== state.attrScale) {
            state.attrScale = scaleValue;
            state.scale = clamp(scaleValue, minScale(), maxScale());
            moved = true;
          }
        }
        if (!state.painted) paint(false);
        else if (moved) paint(true);
      };
    },
    function () {
      if (typeof this.__qchatMovableSync === "function") this.__qchatMovableSync();
    }
  );

  var COVER_VIEW_CSS = ":host{display:block;position:relative;box-sizing:border-box}";
  var CoverView = base(["scroll-top"], COVER_VIEW_CSS, function (root) {
    root.innerHTML = "<slot></slot>";
  }, function () {
    if (!this.hasAttribute("scroll-top")) return;
    var top = numberAttr(this, "scroll-top", 0);
    if (this.scrollTop !== top) this.scrollTop = top;
  });

  var COVER_IMAGE_CSS = ":host{display:inline-block;position:relative;overflow:hidden}" +
    "img{display:block;width:100%;height:100%;border:0}";
  var CoverImage = base(["src"], COVER_IMAGE_CSS, function (root) {
    root.innerHTML = "<img part=\"image\" alt=\"\" />";
    var image = root.querySelector("img");
    var self = this;
    image.addEventListener("load", function () {
      emit(self, "load", { width: image.naturalWidth || 0, height: image.naturalHeight || 0 });
    });
    image.addEventListener("error", function () {
      emit(self, "error", { errMsg: "cover-image load failed" });
    });
    this.__qchatCoverImage = image;
  }, function () {
    var image = this.__qchatCoverImage;
    if (!image) return;
    var src = this.getAttribute("src");
    if (src === null) image.removeAttribute("src");
    else if (image.getAttribute("src") !== src) image.setAttribute("src", src);
  });

  var MATCH_MEDIA_CSS = ":host{display:contents}";
  var MatchMedia = base(
    ["min-width", "max-width", "min-height", "max-height", "width", "height", "orientation"],
    MATCH_MEDIA_CSS,
    function (root) {
      root.innerHTML = "<slot></slot>";
      var self = this;
      var state = { query: "", media: null, matches: false };
      this.__qchatMatchMedia = state;
      state.handler = function (event) { apply(event.matches); };
      function apply(matches) {
        state.matches = matches === true;
        self.style.display = state.matches ? "contents" : "none";
        self.dataset.matched = String(state.matches);
      }
      this.__qchatMatchApply = apply;
      function query() {
        var parts = [];
        var pairs = [
          ["min-width", "(min-width:"], ["max-width", "(max-width:"],
          ["min-height", "(min-height:"], ["max-height", "(max-height:"],
          ["width", "(width:"], ["height", "(height:"]
        ];
        for (var index = 0; index < pairs.length; index += 1) {
          var value = self.getAttribute(pairs[index][0]);
          if (value === null || value === "") continue;
          parts.push(pairs[index][1] + value + ")");
        }
        var orientation = self.getAttribute("orientation");
        if (orientation === "portrait" || orientation === "landscape") {
          parts.push("(orientation:" + orientation + ")");
        }
        return parts.join(" and ");
      }
      this.__qchatMatchSync = function () {
        var next = query();
        if (next === state.query && state.media) {
          apply(state.media.matches);
          return;
        }
        if (state.media) {
          if (typeof state.media.removeEventListener === "function") {
            state.media.removeEventListener("change", state.handler);
          } else if (typeof state.media.removeListener === "function") {
            state.media.removeListener(state.handler);
          }
        }
        state.query = next;
        if (!next || typeof window === "undefined" || typeof window.matchMedia !== "function") {
          state.media = null;
          apply(false);
          return;
        }
        var media = window.matchMedia(next);
        state.media = media;
        if (typeof media.addEventListener === "function") media.addEventListener("change", state.handler);
        else if (typeof media.addListener === "function") media.addListener(state.handler);
        apply(media.matches);
      };
      this.__qchatCleanup = function () {
        if (!state.media) return;
        if (typeof state.media.removeEventListener === "function") {
          state.media.removeEventListener("change", state.handler);
        } else if (typeof state.media.removeListener === "function") {
          state.media.removeListener(state.handler);
        }
        state.media = null;
      };
    },
    function () {
      if (typeof this.__qchatMatchSync === "function") this.__qchatMatchSync();
    }
  );

  /** Scroll locking is shared by every visible page-container. */
  var pageContainerLocks = 0;
  var pageContainerOverflow = "";
  function lockPageScroll() {
    if (typeof document === "undefined") return;
    var root = document.documentElement;
    if (!root) return;
    pageContainerLocks += 1;
    if (pageContainerLocks > 1) return;
    pageContainerOverflow = root.style.overflow || "";
    root.style.overflow = "hidden";
  }
  function unlockPageScroll() {
    if (typeof document === "undefined") return;
    if (pageContainerLocks > 0) pageContainerLocks -= 1;
    if (pageContainerLocks > 0) return;
    var root = document.documentElement;
    if (!root) return;
    root.style.overflow = pageContainerOverflow;
  }

  var PAGE_CONTAINER_CSS = ":host{position:fixed;left:0;right:0;top:0;bottom:0;z-index:1000;display:none}" +
    ".backdrop{position:absolute;left:0;right:0;top:0;bottom:0;background:rgba(0,0,0,.6);opacity:0;" +
    "transition:opacity var(--qchat-pc-duration,300ms) ease}" +
    ".panel{position:absolute;background:#fff;color:inherit;box-sizing:border-box;overflow:auto;" +
    "transition:transform var(--qchat-pc-duration,300ms) ease,opacity var(--qchat-pc-duration,300ms) ease}" +
    ":host([data-position=bottom]) .panel{left:0;right:0;bottom:0;transform:translateY(100%)}" +
    ":host([data-position=top]) .panel{left:0;right:0;top:0;transform:translateY(-100%)}" +
    ":host([data-position=right]) .panel{top:0;bottom:0;right:0;transform:translateX(100%)}" +
    ":host([data-position=left]) .panel{top:0;bottom:0;left:0;transform:translateX(-100%)}" +
    ":host([data-position=center]) .panel{left:50%;top:50%;transform:translate(-50%,-50%) scale(.92);opacity:0}" +
    ":host([data-open=true]) .backdrop{opacity:1}" +
    ":host([data-open=true][data-position=center]) .panel{transform:translate(-50%,-50%);opacity:1}" +
    ":host([data-open=true]:not([data-position=center])) .panel{transform:none;opacity:1}";
  var PageContainer = base(
    ["show", "duration", "position", "round", "overlay", "close-on-slide-down",
      "overlay-style", "custom-style", "z-index"],
    PAGE_CONTAINER_CSS,
    function (root) {
      root.innerHTML = "<div class=\"backdrop\" part=\"backdrop\"></div>" +
        "<div class=\"panel\" part=\"panel\"><slot></slot></div>";
      var self = this;
      var state = { shown: false, locked: false, timer: null, drag: null };
      var backdrop = root.querySelector(".backdrop");
      var panel = root.querySelector(".panel");
      this.__qchatPageContainer = state;
      this.__qchatPageContainerParts = { backdrop: backdrop, panel: panel };

      function duration() { return Math.max(0, numberAttr(self, "duration", 300)); }
      function settle(callback) {
        if (state.timer !== null) clearTimeout(state.timer);
        if (duration() === 0) {
          state.timer = null;
          callback();
          return;
        }
        state.timer = setTimeout(function () {
          state.timer = null;
          callback();
        }, duration());
      }
      function open() {
        if (state.shown) return;
        state.shown = true;
        emit(self, "beforeenter", {});
        self.style.display = "block";
        lockPageScroll();
        state.locked = true;
        // display:block and the open attribute must be a frame apart, or the
        // browser paints the final state and the transition never runs.
        requestAnimationFrame(function () {
          self.dataset.open = "true";
          emit(self, "enter", {});
          settle(function () { emit(self, "afterenter", {}); });
        });
      }
      function close() {
        if (!state.shown) return;
        state.shown = false;
        emit(self, "beforeleave", {});
        self.dataset.open = "false";
        emit(self, "leave", {});
        settle(function () {
          self.style.display = "none";
          if (state.locked) {
            unlockPageScroll();
            state.locked = false;
          }
          emit(self, "afterleave", {});
        });
      }
      this.__qchatPageContainerOpen = open;
      this.__qchatPageContainerClose = close;

      backdrop.addEventListener("click", function () { emit(self, "clickoverlay", {}); });

      var unbind = bindDrag(panel, {
        start: function (point) {
          if (!boolAttr(self, "close-on-slide-down", false)) return false;
          if ((self.getAttribute("position") || "bottom") !== "bottom") return false;
          state.drag = { y: point.y, offset: 0 };
          panel.style.transition = "none";
          return true;
        },
        move: function (point) {
          if (!state.drag) return;
          var offset = Math.max(0, point.y - state.drag.y);
          state.drag.offset = offset;
          panel.style.transform = "translateY(" + offset + "px)";
        },
        end: function () {
          if (!state.drag) return;
          var offset = state.drag.offset;
          state.drag = null;
          panel.style.transition = "";
          panel.style.transform = "";
          if (offset > 80) close();
        }
      });
      this.__qchatCleanup = function () {
        unbind();
        if (state.timer !== null) clearTimeout(state.timer);
        if (state.locked) {
          unlockPageScroll();
          state.locked = false;
        }
      };

      this.__qchatPageContainerSync = function () {
        var position = self.getAttribute("position") || "bottom";
        self.dataset.position = position;
        styleVar(self, "--qchat-pc-duration", duration() + "ms");
        var zIndex = self.getAttribute("z-index");
        if (zIndex !== null) self.style.zIndex = zIndex;
        var base = "position:absolute;left:0;right:0;top:0;bottom:0;";
        if (self.getAttribute("overlay") === "false") base += "background:transparent;";
        backdrop.setAttribute("style", base + (self.getAttribute("overlay-style") || ""));
        var custom = self.getAttribute("custom-style");
        panel.setAttribute("style", custom || "");
        if (boolAttr(self, "round", false)) {
          panel.style.borderRadius = position === "bottom" ? "16px 16px 0 0"
            : position === "top" ? "0 0 16px 16px"
              : position === "left" ? "0 16px 16px 0"
                : position === "right" ? "16px 0 0 16px" : "16px";
        } else {
          panel.style.borderRadius = "";
        }
        if (boolAttr(self, "show", false)) open();
        else close();
      };
    },
    function () {
      if (typeof this.__qchatPageContainerSync === "function") this.__qchatPageContainerSync();
    }
  );

  var TAB_CSS = ":host{display:block}" +
    ".bar{display:flex;align-items:stretch;background:var(--qchat-tab-bg,#ffffff);" +
    "color:var(--qchat-tab-fg,#6b7280);border-top:1px solid rgba(0,0,0,.08)}" +
    ".item{flex:1;appearance:none;border:0;background:transparent;color:inherit;font:inherit;" +
    "padding:6px 0;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:2px}" +
    ".item[data-selected=true]{color:var(--qchat-tab-active,#3b82f6)}" +
    ".label{font-size:11px}";
  var TabBar = base(
    ["items", "selected", "color", "selected-color", "background-color", "border-style"],
    TAB_CSS,
    function (root) {
      root.innerHTML = "<div class=\"bar\" part=\"bar\"></div>";
      this.__qchatBar = root.querySelector(".bar");
    },
    function () {
      var bar = this.__qchatBar;
      if (!bar) return;
      var self = this;
      var items = jsonAttr(this, "items", []);
      if (!Array.isArray(items)) items = [];
      var selected = numberAttr(this, "selected", 0);
      clearChildren(bar);
      var background = this.getAttribute("background-color");
      if (background) bar.style.background = background;
      var color = this.getAttribute("color");
      if (color) bar.style.color = color;
      for (var index = 0; index < items.length; index += 1) {
        var entry = items[index] || {};
        var button = document.createElement("button");
        button.setAttribute("type", "button");
        button.setAttribute("class", "item");
        button.dataset.index = String(index);
        button.dataset.selected = String(index === selected);
        if (index === selected) {
          var selectedColor = this.getAttribute("selected-color");
          if (selectedColor) button.style.color = selectedColor;
        }
        var label = document.createElement("span");
        label.setAttribute("class", "label");
        label.textContent = String(entry.text === undefined ? "" : entry.text);
        button.appendChild(label);
        button.addEventListener("click", (function (position) {
          return function () {
            self.setAttribute("selected", String(position));
            emit(self, "tap", { index: position });
            emit(self, "change", { index: position });
          };
        })(index));
        bar.appendChild(button);
      }
    }
  );

  var VIDEO_CSS = ":host{display:block;position:relative;overflow:hidden;background:#000}" +
    "video{display:block;width:100%;height:100%;background:#000}";
  var Video = base(
    ["src", "controls", "autoplay", "loop", "muted", "poster", "object-fit",
      "show-fullscreen-btn", "show-play-btn", "show-center-play-btn", "show-progress",
      "show-mute-btn", "enable-danmu", "danmu-btn", "danmu-list", "initial-time",
      "play-btn-position"],
    VIDEO_CSS,
    function (root) {
      root.innerHTML = "<video part=\"video\" playsinline preload=\"metadata\"></video>";
      var video = root.querySelector("video");
      var self = this;
      function forward(type) {
        video.addEventListener(type, function () {
          if (type === "error") {
            emit(self, "error", { errMsg: "video playback failed" });
          } else if (type === "timeupdate") {
            emit(self, "timeupdate", {
              currentTime: typeof video.currentTime === "number" ? video.currentTime : 0,
              duration: typeof video.duration === "number" && isFinite(video.duration) ? video.duration : 0
            });
          } else if (type === "fullscreenchange") {
            emit(self, "fullscreenchange", {
              fullScreen: document.fullscreenElement === video || video.webkitDisplayingFullscreen === true
            });
          } else {
            emit(self, type, {});
          }
        });
      }
      forward("play");
      forward("pause");
      forward("ended");
      forward("timeupdate");
      forward("error");
      forward("fullscreenchange");
      this.__qchatVideo = video;
    },
    function () {
      var video = this.__qchatVideo;
      if (!video) return;
      var self = this;
      var src = this.getAttribute("src");
      if (src === null || src === "") {
        video.removeAttribute("src");
        self.__qchatRefusedSrc = null;
      } else if (remoteMedia(src)) {
        video.removeAttribute("src");
        if (self.__qchatRefusedSrc !== src) {
          self.__qchatRefusedSrc = src;
          emit(self, "error", { errMsg: "network video src is not supported; use a package asset" });
        }
      } else {
        self.__qchatRefusedSrc = null;
        if (video.getAttribute("src") !== src) {
          video.setAttribute("src", src);
          if (typeof video.load === "function") video.load();
        }
      }
      video.controls = boolAttr(this, "controls", true);
      video.autoplay = boolAttr(this, "autoplay", false);
      video.loop = boolAttr(this, "loop", false);
      video.muted = boolAttr(this, "muted", false);
      video.playsInline = true;
      var poster = this.getAttribute("poster");
      if (poster !== null && poster !== "" && !remoteMedia(poster)) video.setAttribute("poster", poster);
      else video.removeAttribute("poster");
      var fit = this.getAttribute("object-fit");
      video.style.objectFit = fit === "fill" || fit === "cover" ? fit : "contain";
      // The native player owns its chrome, so the WeChat control flags are
      // reflected for the host and the page instead of being drawn twice.
      var flags = ["show-fullscreen-btn", "show-play-btn", "show-center-play-btn", "show-progress",
        "show-mute-btn", "enable-danmu", "danmu-btn", "danmu-list", "initial-time",
        "play-btn-position"];
      for (var flagIndex = 0; flagIndex < flags.length; flagIndex += 1) {
        var flag = flags[flagIndex];
        if (this.hasAttribute(flag)) video.setAttribute("data-" + flag, this.getAttribute(flag) || "");
        else video.removeAttribute("data-" + flag);
      }
    }
  );

  var NAV_CSS = ":host{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 12px;" +
    "box-sizing:border-box;background:var(--qchat-nav-bg,#ffffff);color:var(--qchat-nav-fg,#111111);" +
    "font:inherit;font-weight:600;border-bottom:1px solid rgba(0,0,0,.08)}" +
    ".back{appearance:none;border:0;background:transparent;color:inherit;font:inherit;padding:6px;cursor:pointer}" +
    ".home{appearance:none;border:0;background:transparent;color:inherit;font:inherit;padding:6px;cursor:pointer}" +
    ".title{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    ".spinner{width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;" +
    "border-radius:50%;animation:qchat-spin .8s linear infinite}";
  var NavigationBar = base(
    ["title", "back", "color", "background", "loading", "front-color", "background-color", "home-button"],
    NAV_CSS,
    function (root) {
      root.innerHTML = "<button class=\"back\" part=\"back\" aria-label=\"Back\">&#8249;</button>" +
        "<button class=\"home\" part=\"home\" aria-label=\"Home\" hidden>&#8962;</button>" +
        "<span class=\"title\" part=\"title\"></span><span class=\"spinner\" part=\"loading\" hidden></span>";
      var self = this;
      var back = root.querySelector(".back");
      back.addEventListener("click", function () { emit(self, "navback", {}); });
      this.__qchatNav = root;
    },
    function () {
      var root = this.__qchatNav;
      if (!root) return;
      root.querySelector(".title").textContent = this.getAttribute("title") || "";
      root.querySelector(".back").hidden = !boolAttr(this, "back", false);
      root.querySelector(".home").hidden = !boolAttr(this, "home-button", false);
      root.querySelector(".spinner").hidden = !boolAttr(this, "loading", false);
      // front-color/background-color are the <page-meta> spelling the
      // component accepts as an alias for color/background.
      this.style.color = this.getAttribute("color") || this.getAttribute("front-color") || "#111111";
      this.style.background = this.getAttribute("background") ||
        this.getAttribute("background-color") || "#ffffff";
    }
  );

  var CANVAS_CSS = ":host{display:block;position:relative}" +
    "canvas{display:block;width:100%;height:100%;touch-action:none}";
  function canvasBox(canvas) {
    var rect = typeof canvas.getBoundingClientRect === "function" ? canvas.getBoundingClientRect() : null;
    var width = rect && rect.width ? rect.width : (canvas.clientWidth || 300);
    var height = rect && rect.height ? rect.height : (canvas.clientHeight || 150);
    return { width: width, height: height };
  }
  function canvasPreload(actions) {
    // The wx-image component shadows the DOM Image constructor in this
    // scope, so the loader must go through the window global.
    var Loader = typeof window !== "undefined" ? window.Image : null;
    var sources = {};
    var pending = [];
    for (var index = 0; index < actions.length; index += 1) {
      var action = actions[index];
      if (!action) continue;
      var source;
      if (action.op === "pattern") source = action.image;
      else if (action.op === "call" && action.method === "drawImage") source = action.args && action.args[0];
      else continue;
      if (typeof source !== "string" || sources[source]) continue;
      sources[source] = null;
      if (typeof Loader !== "function") continue;
      (function (path) {
        pending.push(new Promise(function (resolve) {
          var image = new Loader();
          image.onload = function () { sources[path] = image; resolve(); };
          image.onerror = function () { resolve(); };
          image.src = path;
        }));
      })(source);
    }
    if (pending.length === 0) return Promise.resolve(sources);
    return Promise.all(pending).then(function () { return sources; });
  }
  function canvasApply(element, canvas, ctx, actions, images) {
    for (var index = 0; index < actions.length; index += 1) {
      var action = actions[index] || {};
      if (action.op === "set") {
        if (action.key === "font") element.__qchatFont = action.value;
        ctx[action.key] = action.value;
      } else if (action.op === "fontSize") {
        element.__qchatFont = Number(action.value) + "px sans-serif";
        ctx.font = element.__qchatFont;
      } else if (action.op === "clear") {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      } else if (action.op === "resize") {
        element.__qchatExplicit = true;
        canvas.width = Math.max(1, Math.round(Number(action.width)));
        canvas.height = Math.max(1, Math.round(Number(action.height)));
      } else if (action.op === "gradient") {
        var gradient = action.kind === "radial"
          ? ctx.createRadialGradient.apply(ctx, action.args)
          : ctx.createLinearGradient.apply(ctx, action.args);
        element.__qchatGradients = element.__qchatGradients || {};
        element.__qchatGradients[action.id] = gradient;
      } else if (action.op === "colorStop") {
        var stops = element.__qchatGradients || {};
        if (stops[action.id]) stops[action.id].addColorStop(Number(action.offset), String(action.color));
      } else if (action.op === "setGradient") {
        var gradients = element.__qchatGradients || {};
        if (gradients[action.id]) ctx[action.key] = gradients[action.id];
      } else if (action.op === "pattern") {
        if (typeof ctx.createPattern !== "function") {
          throw { code: "CANVAS_UNSUPPORTED_METHOD", message: "createPattern is not a 2D context method." };
        }
        var source = images[action.image];
        if (!source) continue;
        var pattern = ctx.createPattern(source, String(action.repetition || "repeat"));
        element.__qchatPatterns = element.__qchatPatterns || {};
        element.__qchatPatterns[action.id] = pattern;
      } else if (action.op === "setPattern") {
        var patterns = element.__qchatPatterns || {};
        if (patterns[action.id]) ctx[action.key] = patterns[action.id];
      } else if (action.op === "fillPath" || action.op === "strokePath" || action.op === "clipPath") {
        // The service records Path2D commands; the WebView replays them into
        // its own Path2D so fill/stroke/clip receive a real path object.
        var PathCtor = typeof window !== "undefined" ? window.Path2D : undefined;
        if (typeof PathCtor !== "function") {
          throw { code: "CANVAS_UNSUPPORTED_METHOD", message: "This WebView has no Path2D." };
        }
        var path = new PathCtor();
        var pathOps = Array.isArray(action.ops) ? action.ops : [];
        for (var pathIndex = 0; pathIndex < pathOps.length; pathIndex += 1) {
          var pathOp = pathOps[pathIndex] || {};
          var pathMethod = path[pathOp.op];
          if (typeof pathMethod !== "function") {
            throw { code: "CANVAS_UNSUPPORTED_METHOD", message: String(pathOp.op) + " is not a Path2D method." };
          }
          pathMethod.apply(path, Array.isArray(pathOp.args) ? pathOp.args : []);
        }
        var pathVerb = action.op === "fillPath" ? "fill" : action.op === "strokePath" ? "stroke" : "clip";
        var pathDraw = ctx[pathVerb];
        if (typeof pathDraw !== "function") {
          throw { code: "CANVAS_UNSUPPORTED_METHOD", message: String(pathVerb) + " is not a 2D context method." };
        }
        pathDraw.apply(ctx, [path].concat(Array.isArray(action.args) ? action.args : []));
      } else if (action.op === "putImageData") {
        // Canvas.createImageData built the buffer in the service; rebuild a
        // real ImageData here and keep the dirty-rectangle arguments intact.
        var imageInfo = action.image || {};
        var imageWidth = Number(imageInfo.width);
        var imageHeight = Number(imageInfo.height);
        var pixelBytes = canvasBase64ToBytes(typeof imageInfo.data === "string" ? imageInfo.data : "");
        if (!isFinite(imageWidth) || !isFinite(imageHeight) || imageWidth <= 0 || imageHeight <= 0 ||
            Math.floor(imageWidth) !== imageWidth || Math.floor(imageHeight) !== imageHeight ||
            pixelBytes.length !== imageWidth * imageHeight * 4) {
          throw { code: "CANVAS_INVALID_DATA", message: "putImageData bytes must be width * height * 4." };
        }
        if (typeof ctx.createImageData !== "function" || typeof ctx.putImageData !== "function") {
          throw { code: "CANVAS_UNSUPPORTED_METHOD", message: "This WebView cannot write image data." };
        }
        var pixelImage = ctx.createImageData(imageWidth, imageHeight);
        pixelImage.data.set(pixelBytes);
        ctx.putImageData.apply(ctx, [pixelImage].concat(Array.isArray(action.args) ? action.args : []));
      } else if (action.op === "call") {
        var method = ctx[action.method];
        if (typeof method !== "function") {
          throw { code: "CANVAS_UNSUPPORTED_METHOD", message: String(action.method) + " is not a 2D context method." };
        }
        var args = Array.isArray(action.args) ? action.args.slice(0) : [];
        if (action.method === "drawImage" && typeof args[0] === "string") {
          if (!images[args[0]]) continue;
          args[0] = images[args[0]];
        }
        method.apply(ctx, args);
      } else {
        throw { code: "CANVAS_INVALID_ACTION", message: "Unknown canvas action." };
      }
    }
  }
  function canvasDraw(element, canvas, actions) {
    if (!Array.isArray(actions)) {
      return Promise.reject({ code: "CANVAS_INVALID_ACTION", message: "actions must be an array." });
    }
    var ctx;
    try {
      ctx = canvas.getContext("2d");
    } catch (error) {
      return Promise.reject({ code: "CANVAS_CONTEXT", message: String(error && error.message || error) });
    }
    if (!ctx) return Promise.reject({ code: "CANVAS_CONTEXT", message: "This WebView has no 2D canvas context." });
    return canvasPreload(actions).then(function (images) {
      try {
        canvasApply(element, canvas, ctx, actions, images);
        return { applied: actions.length, width: canvas.width, height: canvas.height };
      } catch (error) {
        throw { code: error && error.code ? error.code : "CANVAS_DRAW_FAILED", message: String(error && error.message || error) };
      }
    });
  }
  function canvasExport(canvas, data) {
    var fileType = data.fileType === "jpg" || data.fileType === "jpeg" ? "image/jpeg" : "image/png";
    var quality = typeof data.quality === "number" ? Math.max(0, Math.min(1, data.quality)) : 0.92;
    var target = canvas;
    var destWidth = Number(data.destWidth);
    var destHeight = Number(data.destHeight);
    if (isFinite(destWidth) && destWidth > 0 && isFinite(destHeight) && destHeight > 0) {
      var temp = document.createElement("canvas");
      temp.width = Math.round(destWidth);
      temp.height = Math.round(destHeight);
      temp.getContext("2d").drawImage(canvas, 0, 0, temp.width, temp.height);
      target = temp;
    }
    if (typeof target.toDataURL !== "function") {
      return Promise.reject({ code: "CANVAS_EXPORT", message: "This WebView cannot export a canvas." });
    }
    try {
      return Promise.resolve({ dataUrl: target.toDataURL(fileType, quality), width: target.width, height: target.height });
    } catch (error) {
      return Promise.reject({ code: "CANVAS_EXPORT", message: String(error && error.message || error) });
    }
  }
  var CANVAS_BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  function canvasBytesToBase64(bytes) {
    var output = "";
    for (var index = 0; index < bytes.length; index += 3) {
      var first = bytes[index];
      var second = index + 1 < bytes.length ? bytes[index + 1] : 0;
      var third = index + 2 < bytes.length ? bytes[index + 2] : 0;
      var chunk = (first << 16) | (second << 8) | third;
      output += CANVAS_BASE64[(chunk >> 18) & 63] + CANVAS_BASE64[(chunk >> 12) & 63] +
        (index + 1 < bytes.length ? CANVAS_BASE64[(chunk >> 6) & 63] : "=") +
        (index + 2 < bytes.length ? CANVAS_BASE64[chunk & 63] : "=");
    }
    return output;
  }
  function canvasBase64ToBytes(text) {
    var clean = String(text).replace(/[^A-Za-z0-9+/=]/g, "");
    var bytes = [];
    for (var index = 0; index < clean.length; index += 4) {
      var first = CANVAS_BASE64.indexOf(clean.charAt(index));
      var second = CANVAS_BASE64.indexOf(clean.charAt(index + 1));
      var third = clean.charAt(index + 2) === "=" ? -1 : CANVAS_BASE64.indexOf(clean.charAt(index + 2));
      var fourth = clean.charAt(index + 3) === "=" ? -1 : CANVAS_BASE64.indexOf(clean.charAt(index + 3));
      if (first < 0 || second < 0) break;
      bytes.push(((first << 2) | (second >> 4)) & 255);
      if (third >= 0) bytes.push(((second << 4) | (third >> 2)) & 255);
      if (fourth >= 0) bytes.push(((third << 6) | fourth) & 255);
    }
    return bytes;
  }
  function canvasPixelBox(data) {
    var x = Number(data.x);
    var y = Number(data.y);
    var width = Number(data.width);
    var height = Number(data.height);
    if (!isFinite(x) || !isFinite(y) || !isFinite(width) || !isFinite(height) ||
        width <= 0 || height <= 0 || Math.floor(width) !== width || Math.floor(height) !== height) {
      return null;
    }
    return { x: x, y: y, width: width, height: height };
  }
  function canvasRead(canvas, data) {
    var box = canvasPixelBox(data || {});
    if (!box) return Promise.reject({ code: "CANVAS_INVALID_SIZE", message: "Pixel coordinates are invalid." });
    var ctx;
    try {
      ctx = canvas.getContext("2d");
    } catch (error) {
      return Promise.reject({ code: "CANVAS_CONTEXT", message: String(error && error.message || error) });
    }
    if (!ctx || typeof ctx.getImageData !== "function") {
      return Promise.reject({ code: "CANVAS_UNSUPPORTED_METHOD", message: "getImageData is not a 2D context method." });
    }
    try {
      var image = ctx.getImageData(box.x, box.y, box.width, box.height);
      return Promise.resolve({
        width: image.width,
        height: image.height,
        data: canvasBytesToBase64(image.data),
      });
    } catch (error) {
      return Promise.reject({ code: "CANVAS_READ_FAILED", message: String(error && error.message || error) });
    }
  }
  function canvasWrite(canvas, data) {
    var source = data || {};
    var box = canvasPixelBox(source);
    if (!box) return Promise.reject({ code: "CANVAS_INVALID_SIZE", message: "Pixel coordinates are invalid." });
    var bytes = canvasBase64ToBytes(typeof source.data === "string" ? source.data : "");
    if (bytes.length !== box.width * box.height * 4) {
      return Promise.reject({ code: "CANVAS_INVALID_DATA", message: "data must hold width * height * 4 bytes." });
    }
    var ctx;
    try {
      ctx = canvas.getContext("2d");
    } catch (error) {
      return Promise.reject({ code: "CANVAS_CONTEXT", message: String(error && error.message || error) });
    }
    if (!ctx || typeof ctx.putImageData !== "function") {
      return Promise.reject({ code: "CANVAS_UNSUPPORTED_METHOD", message: "putImageData is not a 2D context method." });
    }
    var image = null;
    var ImageCtor = typeof ImageData === "function"
      ? ImageData
      : typeof window !== "undefined" && typeof window.ImageData === "function" ? window.ImageData : null;
    if (ImageCtor) {
      try {
        image = new ImageCtor(new Uint8ClampedArray(bytes), box.width, box.height);
      } catch (error) {
        image = null;
      }
    }
    if (!image && typeof ctx.createImageData === "function") {
      image = ctx.createImageData(box.width, box.height);
      for (var index = 0; index < bytes.length; index += 1) image.data[index] = bytes[index];
    }
    if (!image) {
      return Promise.reject({ code: "CANVAS_UNSUPPORTED_METHOD", message: "This WebView cannot create ImageData." });
    }
    try {
      ctx.putImageData(image, box.x, box.y);
      return Promise.resolve({ width: box.width, height: box.height });
    } catch (error) {
      return Promise.reject({ code: "CANVAS_WRITE_FAILED", message: String(error && error.message || error) });
    }
  }
  function canvasLoadImage(data) {
    var source = data && typeof data.src === "string" ? data.src : "";
    if (source.length === 0) {
      return Promise.reject({ code: "CANVAS_INVALID_SOURCE", message: "An image source is required." });
    }
    var Loader = typeof window !== "undefined" ? window.Image : null;
    if (typeof Loader !== "function") {
      return Promise.reject({ code: "CANVAS_UNSUPPORTED_METHOD", message: "This WebView cannot load an image." });
    }
    return new Promise(function (resolve, reject) {
      var image = new Loader();
      image.onload = function () {
        resolve({
          width: image.naturalWidth || image.width || 0,
          height: image.naturalHeight || image.height || 0,
          src: source,
        });
      };
      image.onerror = function () {
        reject({ code: "CANVAS_IMAGE_LOAD_FAILED", message: "The image could not be loaded." });
      };
      image.src = source;
    });
  }
  var Canvas = base(
    ["type", "canvas-id", "disable-scroll", "hidpi"],
    CANVAS_CSS,
    function (root) {
      var self = this;
      var canvas = document.createElement("canvas");
      canvas.setAttribute("part", "canvas");
      root.appendChild(canvas);
      this.__qchatCanvas = canvas;
      this.__qchatExplicit = false;
      this.__qchatFont = "10px sans-serif";
      this.__qchatFit = function () {
        if (self.__qchatExplicit) return;
        var box = canvasBox(canvas);
        var dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(box.width * dpr));
        canvas.height = Math.max(1, Math.round(box.height * dpr));
      };
      if (typeof window.ResizeObserver === "function") {
        var observer = new ResizeObserver(function () { self.__qchatFit(); });
        observer.observe(this);
        this.__qchatObserver = observer;
      }
      setTimeout(function () { self.__qchatFit(); }, 0);
      if (boolAttr(this, "disable-scroll", false)) {
        canvas.addEventListener("touchmove", function (event) { event.preventDefault(); }, { passive: false });
      }
      this.__qchatCleanup = function () {
        if (self.__qchatObserver) self.__qchatObserver.disconnect();
      };
      this.__qchatDescribe = function () {
        var box = canvasBox(canvas);
        return { tag: "canvas", width: canvas.width, height: canvas.height, cssWidth: box.width, cssHeight: box.height };
      };
      this.__qchatCommand = function (command, params) {
        var data = params || {};
        if (command === "resize") {
          var width = Number(data.width);
          var height = Number(data.height);
          if (!isFinite(width) || width <= 0 || !isFinite(height) || height <= 0) {
            return Promise.reject({ code: "CANVAS_INVALID_SIZE", message: "width and height must be positive." });
          }
          self.__qchatExplicit = true;
          canvas.width = Math.max(1, Math.round(width));
          canvas.height = Math.max(1, Math.round(height));
          return Promise.resolve({ width: canvas.width, height: canvas.height });
        }
        if (command === "draw") return canvasDraw(self, canvas, data.actions);
        if (command === "export") return canvasExport(canvas, data);
        if (command === "read") return canvasRead(canvas, data);
        if (command === "write") return canvasWrite(canvas, data);
        if (command === "image") return canvasLoadImage(data);
        return Promise.reject({ code: "CANVAS_UNKNOWN_COMMAND", message: "Unknown canvas command " + command });
      };
    },
    function () {
      var type = (this.getAttribute("type") || "2d").toLowerCase();
      if (type !== "2d" && this.__qchatCanvasType !== type) {
        this.__qchatCanvasType = type;
        emit(this, "error", { errMsg: "canvas type " + type + " is not supported; use type=\"2d\"" });
      }
      if (this.__qchatFit) this.__qchatFit();
    }
  );

  var CAMERA_CSS = ":host{display:block;position:relative;overflow:hidden;background:#000}" +
    "video{display:block;width:100%;height:100%;object-fit:cover;background:#000}" +
    ".note{position:absolute;left:0;right:0;bottom:0;padding:6px 8px;color:#fff;background:rgba(0,0,0,.55);" +
    "font:12px sans-serif;text-align:center}";
  var Camera = base(
    ["mode", "device-position", "flash", "frame-size", "resolution"],
    CAMERA_CSS,
    function (root) {
      var self = this;
      root.innerHTML = "<video part=\"video\" autoplay playsinline muted></video><div class=\"note\" part=\"note\" hidden></div>";
      var video = root.querySelector("video");
      var note = root.querySelector(".note");
      this.__qchatVideo = video;
      this.__qchatNote = note;
      this.__qchatStream = null;
      this.__qchatCameraState = "idle";
      function message(text) {
        if (!note) return;
        note.textContent = text || "";
        note.hidden = !text;
      }
      function fail(code, text) {
        self.__qchatCameraState = "error";
        message(text);
        emit(self, "error", { errMsg: text, code: code });
      }
      function stopTracks() {
        var stream = self.__qchatStream;
        self.__qchatStream = null;
        if (!stream) return;
        var tracks = stream.getTracks ? stream.getTracks() : [];
        for (var index = 0; index < tracks.length; index += 1) {
          try { tracks[index].stop(); } catch (error) {}
        }
        if (video) video.srcObject = null;
      }
      function constraints() {
        var position = self.getAttribute("device-position") || "back";
        var videoConstraints = { facingMode: position === "front" ? "user" : { ideal: "environment" } };
        var resolution = self.getAttribute("resolution") || "medium";
        if (resolution === "low") {
          videoConstraints.width = { ideal: 320 };
          videoConstraints.height = { ideal: 240 };
        } else if (resolution === "high") {
          videoConstraints.width = { ideal: 1280 };
          videoConstraints.height = { ideal: 720 };
        } else {
          videoConstraints.width = { ideal: 640 };
          videoConstraints.height = { ideal: 480 };
        }
        return { audio: false, video: videoConstraints };
      }
      this.__qchatStart = function () {
        if (self.__qchatCameraState === "starting" || self.__qchatCameraState === "running") {
          return Promise.resolve({});
        }
        if ((self.getAttribute("mode") || "normal") === "scanCode") {
          fail("CAMERA_SCAN_UNSUPPORTED", "mode=\"scanCode\" needs a barcode engine; use mode=\"normal\" and wx.scanCode.");
          return Promise.reject({ code: "API_UNSUPPORTED", message: "scanCode mode is not available." });
        }
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
          fail("CAMERA_UNAVAILABLE", "This WebView has no camera capture API. iOS needs a secure context and the app needs camera permission.");
          return Promise.reject({ code: "API_UNSUPPORTED", message: "getUserMedia is not available." });
        }
        self.__qchatCameraState = "starting";
        message("");
        return navigator.mediaDevices.getUserMedia(constraints()).then(function (stream) {
          self.__qchatStream = stream;
          if (video) {
            video.srcObject = stream;
            var playing = typeof video.play === "function" ? video.play() : null;
            if (playing && typeof playing.catch === "function") playing.catch(function () {});
          }
          self.__qchatCameraState = "running";
          emit(self, "initdone", {});
          return {};
        }, function (error) {
          var text = error && error.message ? error.message : "Camera access was refused.";
          fail("CAMERA_UNAVAILABLE", text);
          throw { code: "API_PERMISSION_DENIED", message: text };
        });
      };
      this.__qchatStop = function () {
        if (self.__qchatCameraState === "idle" || self.__qchatCameraState === "stopped") return Promise.resolve({});
        stopTracks();
        self.__qchatCameraState = "stopped";
        message("Camera stopped.");
        emit(self, "stop", {});
        return Promise.resolve({});
      };
      this.__qchatApplyFlash = function () {
        var stream = self.__qchatStream;
        var flash = self.getAttribute("flash") || "off";
        if (!stream || typeof stream.getVideoTracks !== "function") return Promise.resolve({});
        var tracks = stream.getVideoTracks();
        if (!tracks.length || typeof tracks[0].applyConstraints !== "function") return Promise.resolve({});
        return tracks[0].applyConstraints({ advanced: [{ torch: flash === "torch" }] }).then(function () {
          return { flash: flash === "torch" ? "continuous" : "off" };
        }, function () {
          return { flash: "unsupported" };
        });
      };
      this.__qchatTakePhoto = function (params) {
        if (self.__qchatCameraState !== "running" || !video || !video.videoWidth) {
          return Promise.reject({ code: "CAMERA_NOT_READY", message: "The camera is not ready to capture." });
        }
        var canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        var ctx = canvas.getContext("2d");
        if (!ctx || typeof canvas.toDataURL !== "function") {
          return Promise.reject({ code: "CAMERA_CAPTURE", message: "This WebView cannot capture a frame." });
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        var quality = params.quality === "high" ? 0.92 : params.quality === "low" ? 0.5 : 0.8;
        return Promise.resolve({
          tempImagePath: canvas.toDataURL("image/jpeg", quality),
          width: canvas.width,
          height: canvas.height
        });
      };
      this.__qchatCommand = function (command, params) {
        if (command === "start") return self.__qchatStart();
        if (command === "stop") return self.__qchatStop();
        if (command === "flash") return self.__qchatApplyFlash();
        if (command === "takePhoto") return self.__qchatTakePhoto(params || {});
        return Promise.reject({ code: "CAMERA_UNKNOWN_COMMAND", message: "Unknown camera command " + command });
      };
      function onVisibility() {
        if (!self.__qchatStream) return;
        var hidden = document.visibilityState === "hidden";
        var tracks = self.__qchatStream.getVideoTracks ? self.__qchatStream.getVideoTracks() : [];
        for (var index = 0; index < tracks.length; index += 1) tracks[index].enabled = !hidden;
        if (hidden) emit(self, "stop", { reason: "background" });
        else emit(self, "initdone", { reason: "foreground" });
      }
      document.addEventListener("visibilitychange", onVisibility);
      this.__qchatCleanup = function () {
        document.removeEventListener("visibilitychange", onVisibility);
        stopTracks();
        self.__qchatCameraState = "stopped";
      };
    },
    function () {
      if (!this.__qchatStart) return;
      var mode = this.getAttribute("mode") || "normal";
      var position = this.getAttribute("device-position") || "back";
      var swallow = function (pending) {
        if (pending && typeof pending.catch === "function") pending.catch(function () {});
        return pending;
      };
      if (mode === "scanCode") {
        swallow(this.__qchatStart());
        return;
      }
      if (this.__qchatCameraState === "idle") {
        this.__qchatPosition = position;
        swallow(this.__qchatStart());
      } else if (this.__qchatPosition !== position) {
        this.__qchatPosition = position;
        var self = this;
        swallow(this.__qchatStop().then(function () { return self.__qchatStart(); }));
      }
      this.__qchatApplyFlash();
    }
  );

  var MAP_TILE_SIZE = 256;
  function mapWorldSize(zoom) { return MAP_TILE_SIZE * Math.pow(2, zoom); }
  function mapLonToX(longitude, zoom) { return (longitude + 180) / 360 * mapWorldSize(zoom); }
  function mapLatToY(latitude, zoom) {
    var value = clamp(latitude, -85.05112878, 85.05112878);
    var radians = value * Math.PI / 180;
    return (1 - Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI) / 2 * mapWorldSize(zoom);
  }
  function mapXToLon(x, zoom) { return x / mapWorldSize(zoom) * 360 - 180; }
  function mapYToLat(y, zoom) {
    var value = Math.PI - 2 * Math.PI * y / mapWorldSize(zoom);
    return 180 / Math.PI * Math.atan(0.5 * (Math.exp(value) - Math.exp(-value)));
  }
  function mapStep(zoom) {
    if (zoom >= 17) return 0.005;
    if (zoom >= 15) return 0.01;
    if (zoom >= 13) return 0.05;
    if (zoom >= 11) return 0.1;
    if (zoom >= 9) return 0.5;
    if (zoom >= 7) return 1;
    if (zoom >= 5) return 5;
    if (zoom >= 3) return 10;
    return 30;
  }
  function mapProvider(element) {
    var single = window.__qchatMapProvider;
    if (single && typeof single.draw === "function") return single;
    var many = window.__qchatMapProviders;
    if (many && typeof many === "object") {
      var name = element.getAttribute("provider") || "default";
      var chosen = many[name] || many.default;
      if (chosen && typeof chosen.draw === "function") return chosen;
    }
    return null;
  }
  var MAP_CSS = ":host{display:block;position:relative;overflow:hidden;background:#e8eef3;touch-action:none}" +
    "canvas{display:block;width:100%;height:100%}" +
    ".markers{position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none}" +
    ".marker{position:absolute;left:0;top:0;transform:translate(-50%,-100%);appearance:none;border:0;" +
    "background:transparent;padding:0;margin:0;pointer-events:auto;cursor:pointer}" +
    ".pin{display:block;width:22px;height:30px;border-radius:50% 50% 6px 50%;background:#e64340;" +
    "border:2px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,.35);transform:rotate(45deg)}";
  var Map = base(
    ["longitude", "latitude", "scale", "min-scale", "max-scale", "markers", "covers", "polyline",
      "circles", "controls", "include-points", "show-location", "polygons", "subkey", "layer-style",
      "rotate", "skew", "enable-3D", "show-compass", "show-scale", "enable-overlooking", "enable-zoom",
      "enable-scroll", "enable-rotate", "enable-satellite", "enable-traffic", "enable-poi",
      "enable-building", "setting"],
    MAP_CSS,
    function (root) {
      var self = this;
      root.innerHTML = "<canvas part=\"canvas\"></canvas><div class=\"markers\" part=\"markers\"></div>";
      var canvas = root.querySelector("canvas");
      var layer = root.querySelector(".markers");
      var state = {
        center: {
          latitude: numberAttr(self, "latitude", 39.90923),
          longitude: numberAttr(self, "longitude", 116.397428)
        },
        zoom: clamp(numberAttr(self, "scale", 16), numberAttr(self, "min-scale", 3), numberAttr(self, "max-scale", 20)),
        offset: { x: 0, y: 0 },
        overrides: {},
        pointers: {},
        dragStart: null,
        pinchStart: null,
        moved: false,
        drawTimer: null,
        providerError: false
      };
      this.__qchatMapState = state;
      this.__qchatCanvas = canvas;
      this.__qchatMarkerLayer = layer;
      function view() {
        var rect = typeof self.getBoundingClientRect === "function" ? self.getBoundingClientRect() : null;
        var width = rect && rect.width ? rect.width : (self.clientWidth || 320);
        var height = rect && rect.height ? rect.height : (self.clientHeight || 240);
        return { width: width, height: height };
      }
      function world() {
        return {
          x: mapLonToX(state.center.longitude, state.zoom),
          y: mapLatToY(state.center.latitude, state.zoom)
        };
      }
      function toScreen(latitude, longitude, size, origin) {
        return {
          x: mapLonToX(longitude, state.zoom) - origin.x + size.width / 2 + state.offset.x,
          y: mapLatToY(latitude, state.zoom) - origin.y + size.height / 2 + state.offset.y
        };
      }
      function toLatLng(x, y, size, origin) {
        var worldX = origin.x + x - size.width / 2 - state.offset.x;
        var worldY = origin.y + y - size.height / 2 - state.offset.y;
        return { longitude: mapXToLon(worldX, state.zoom), latitude: mapYToLat(worldY, state.zoom) };
      }
      function drawGrid(ctx, size, origin) {
        ctx.fillStyle = "#e8eef3";
        ctx.fillRect(0, 0, size.width, size.height);
        var step = mapStep(state.zoom);
        var northWest = toLatLng(0, 0, size, origin);
        var southEast = toLatLng(size.width, size.height, size, origin);
        ctx.strokeStyle = "rgba(80,110,140,.28)";
        ctx.lineWidth = 1;
        ctx.font = "10px sans-serif";
        ctx.fillStyle = "rgba(45,65,85,.7)";
        var longitude = Math.ceil(northWest.longitude / step) * step;
        for (var guardX = 0; guardX < 400 && longitude <= southEast.longitude + step; guardX += 1) {
          var x = toScreen(state.center.latitude, longitude, size, origin).x;
          if (x >= -1 && x <= size.width + 1) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, size.height);
            ctx.stroke();
            ctx.fillText(longitude.toFixed(step < 1 ? 2 : 0), x + 3, 12);
          }
          longitude += step;
        }
        var latitude = Math.floor(northWest.latitude / step) * step;
        for (var guardY = 0; guardY < 400 && latitude >= southEast.latitude - step; guardY += 1) {
          var y = toScreen(latitude, state.center.longitude, size, origin).y;
          if (y >= -1 && y <= size.height + 1) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(size.width, y);
            ctx.stroke();
            ctx.fillText(latitude.toFixed(step < 1 ? 2 : 0), 3, y - 3);
          }
          latitude -= step;
        }
      }
      function drawBase(ctx, size, origin) {
        var provider = mapProvider(self);
        if (!provider) {
          drawGrid(ctx, size, origin);
          return;
        }
        try {
          provider.draw(ctx, {
            center: { latitude: state.center.latitude, longitude: state.center.longitude },
            zoom: state.zoom,
            width: size.width,
            height: size.height,
            offset: state.offset,
            project: function (latitude, longitude) { return toScreen(latitude, longitude, size, origin); }
          });
        } catch (error) {
          if (!state.providerError) {
            state.providerError = true;
            emit(self, "error", { errMsg: "map provider failed: " + (error && error.message ? error.message : error) });
          }
          drawGrid(ctx, size, origin);
        }
      }
      function drawCircles(ctx, size, origin) {
        var list = jsonAttr(self, "circles", []);
        if (!Array.isArray(list)) return;
        for (var index = 0; index < list.length; index += 1) {
          var circle = list[index] || {};
          var latitude = Number(circle.latitude) || 0;
          var center = toScreen(latitude, Number(circle.longitude) || 0, size, origin);
          var meters = 156543.03392 * Math.cos(latitude * Math.PI / 180) / Math.pow(2, state.zoom);
          var radius = Math.max(1, (Number(circle.radius) || 0) / (meters || 1));
          ctx.beginPath();
          ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
          if (circle.fillColor) {
            ctx.fillStyle = circle.fillColor;
            ctx.fill();
          }
          if (circle.color) {
            ctx.strokeStyle = circle.color;
            ctx.lineWidth = Number(circle.strokeWidth) || 1;
            ctx.stroke();
          }
        }
      }
      function drawPolygons(ctx, size, origin) {
        var list = jsonAttr(self, "polygons", []);
        if (!Array.isArray(list)) return;
        for (var index = 0; index < list.length; index += 1) {
          var polygon = list[index] || {};
          var points = Array.isArray(polygon.points) ? polygon.points : [];
          if (points.length < 2) continue;
          ctx.beginPath();
          for (var pointIndex = 0; pointIndex < points.length; pointIndex += 1) {
            var point = toScreen(Number(points[pointIndex].latitude) || 0, Number(points[pointIndex].longitude) || 0, size, origin);
            if (pointIndex === 0) ctx.moveTo(point.x, point.y);
            else ctx.lineTo(point.x, point.y);
          }
          ctx.closePath();
          if (polygon.fillColor) {
            ctx.fillStyle = polygon.fillColor;
            ctx.fill();
          }
          if (polygon.strokeColor || polygon.color) {
            ctx.strokeStyle = polygon.strokeColor || polygon.color;
            ctx.lineWidth = Number(polygon.strokeWidth) || 1;
            ctx.stroke();
          }
        }
      }
      function drawPolylines(ctx, size, origin) {
        var list = jsonAttr(self, "polyline", []);
        if (!Array.isArray(list)) return;
        for (var index = 0; index < list.length; index += 1) {
          var line = list[index] || {};
          var points = Array.isArray(line.points) ? line.points : [];
          if (points.length < 2) continue;
          ctx.beginPath();
          for (var pointIndex = 0; pointIndex < points.length; pointIndex += 1) {
            var point = toScreen(Number(points[pointIndex].latitude) || 0, Number(points[pointIndex].longitude) || 0, size, origin);
            if (pointIndex === 0) ctx.moveTo(point.x, point.y);
            else ctx.lineTo(point.x, point.y);
          }
          ctx.strokeStyle = line.color || "#2563eb";
          ctx.lineWidth = Number(line.width) || 2;
          ctx.stroke();
        }
      }
      function drawLocation(ctx, size, origin) {
        var point = toScreen(state.center.latitude, state.center.longitude, size, origin);
        ctx.beginPath();
        ctx.arc(point.x, point.y, 12, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(26,115,232,.18)";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(point.x, point.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = "#1a73e8";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }
      function markersOf() {
        var list = jsonAttr(self, "markers", []);
        if (!Array.isArray(list)) return [];
        var output = [];
        for (var index = 0; index < list.length; index += 1) {
          var source = list[index] || {};
          var override = state.overrides[String(source.id)];
          if (!override) {
            output.push(source);
            continue;
          }
          var copy = {};
          for (var name in source) {
            if (Object.prototype.hasOwnProperty.call(source, name)) copy[name] = source[name];
          }
          copy.latitude = override.latitude;
          copy.longitude = override.longitude;
          output.push(copy);
        }
        return output;
      }
      function positionMarkers(size, origin) {
        if (!layer) return;
        clearChildren(layer);
        var list = markersOf();
        for (var index = 0; index < list.length; index += 1) {
          var marker = list[index];
          var point = toScreen(Number(marker.latitude) || 0, Number(marker.longitude) || 0, size, origin);
          var button = document.createElement("button");
          button.setAttribute("type", "button");
          button.setAttribute("class", "marker");
          button.style.left = point.x + "px";
          button.style.top = point.y + "px";
          button.setAttribute("aria-label", String(marker.title || marker.id || "marker"));
          var pin = document.createElement("span");
          pin.setAttribute("class", "pin");
          pin.style.width = (Number(marker.width) || 22) + "px";
          pin.style.height = (Number(marker.height) || 30) + "px";
          button.appendChild(pin);
          button.addEventListener("click", (function (id) {
            return function (event) {
              if (event && typeof event.stopPropagation === "function") event.stopPropagation();
              emit(self, "markertap", { markerId: id });
            };
          })(marker.id));
          layer.appendChild(button);
        }
      }
      function draw() {
        var size = view();
        var dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(size.width * dpr));
        canvas.height = Math.max(1, Math.round(size.height * dpr));
        var ctx = canvas.getContext("2d");
        if (!ctx) return;
        if (typeof ctx.setTransform === "function") ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        else ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, size.width, size.height);
        var origin = world();
        drawBase(ctx, size, origin);
        drawCircles(ctx, size, origin);
        drawPolygons(ctx, size, origin);
        drawPolylines(ctx, size, origin);
        if (boolAttr(self, "show-location", false)) drawLocation(ctx, size, origin);
        positionMarkers(size, origin);
        emit(self, "updated", {});
      }
      this.__qchatDraw = draw;
      this.__qchatScheduleDraw = function () {
        if (state.drawTimer !== null) return;
        state.drawTimer = setTimeout(function () {
          state.drawTimer = null;
          draw();
        }, 0);
      };
      function regionEvent(type, causedBy) {
        var size = view();
        var origin = world();
        var northWest = toLatLng(0, 0, size, origin);
        var southEast = toLatLng(size.width, size.height, size, origin);
        emit(self, "regionchange", {
          type: type,
          causedBy: causedBy,
          scale: state.zoom,
          centerLocation: { latitude: state.center.latitude, longitude: state.center.longitude },
          region: {
            southwest: { latitude: southEast.latitude, longitude: northWest.longitude },
            northeast: { latitude: northWest.latitude, longitude: southEast.longitude }
          }
        });
      }
      function pointerList() {
        var list = [];
        for (var key in state.pointers) {
          if (Object.prototype.hasOwnProperty.call(state.pointers, key)) list.push(state.pointers[key]);
        }
        return list;
      }
      function pointerDistance(list) {
        if (list.length < 2) return 1;
        var dx = list[0].x - list[1].x;
        var dy = list[0].y - list[1].y;
        return Math.sqrt(dx * dx + dy * dy) || 1;
      }
      function onPointerDown(event) {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        state.pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
        var list = pointerList();
        state.moved = false;
        if (list.length === 1) {
          state.dragStart = { x: list[0].x, y: list[0].y };
          state.pinchStart = null;
          regionEvent("begin", "drag");
        } else if (list.length === 2) {
          state.dragStart = null;
          state.pinchStart = { distance: pointerDistance(list), zoom: state.zoom };
          regionEvent("begin", "scale");
        }
        if (typeof canvas.setPointerCapture === "function") {
          try { canvas.setPointerCapture(event.pointerId); } catch (error) {}
        }
        if (event.preventDefault) event.preventDefault();
      }
      function onPointerMove(event) {
        if (!Object.prototype.hasOwnProperty.call(state.pointers, event.pointerId)) return;
        state.pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
        var list = pointerList();
        if (state.pinchStart && list.length >= 2) {
          if (!boolAttr(self, "enable-zoom", true)) return;
          var ratio = pointerDistance(list) / state.pinchStart.distance;
          state.zoom = clamp(
            state.pinchStart.zoom + Math.log(ratio) / Math.LN2,
            numberAttr(self, "min-scale", 3),
            numberAttr(self, "max-scale", 20)
          );
          state.moved = true;
          self.__qchatScheduleDraw();
        } else if (state.dragStart && list.length === 1) {
          if (!boolAttr(self, "enable-scroll", true)) return;
          state.offset.x = list[0].x - state.dragStart.x;
          state.offset.y = list[0].y - state.dragStart.y;
          if (Math.abs(state.offset.x) + Math.abs(state.offset.y) > 2) state.moved = true;
          self.__qchatScheduleDraw();
        }
        if (event.preventDefault) event.preventDefault();
      }
      function onPointerUp(event) {
        var wasPinch = state.pinchStart !== null;
        var wasDrag = state.dragStart !== null;
        delete state.pointers[event.pointerId];
        if (pointerList().length > 0) return;
        if (wasPinch) {
          state.pinchStart = null;
          draw();
          regionEvent("end", "scale");
        } else if (wasDrag) {
          var origin = world();
          state.center.longitude = mapXToLon(origin.x - state.offset.x, state.zoom);
          state.center.latitude = mapYToLat(origin.y - state.offset.y, state.zoom);
          state.offset.x = 0;
          state.offset.y = 0;
          state.dragStart = null;
          draw();
          regionEvent("end", "drag");
        }
      }
      function onWheel(event) {
        if (!boolAttr(self, "enable-zoom", true)) return;
        if (event.preventDefault) event.preventDefault();
        state.zoom = clamp(
          state.zoom + (event.deltaY > 0 ? -1 : 1),
          numberAttr(self, "min-scale", 3),
          numberAttr(self, "max-scale", 20)
        );
        draw();
        regionEvent("end", "scale");
      }
      function onClick(event) {
        if (state.moved) {
          state.moved = false;
          return;
        }
        var size = view();
        var rect = typeof canvas.getBoundingClientRect === "function" ? canvas.getBoundingClientRect() : { left: 0, top: 0 };
        var point = toLatLng(event.clientX - rect.left, event.clientY - rect.top, size, world());
        emit(self, "tap", { longitude: point.longitude, latitude: point.latitude });
      }
      canvas.addEventListener("pointerdown", onPointerDown);
      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerup", onPointerUp);
      canvas.addEventListener("pointercancel", onPointerUp);
      canvas.addEventListener("wheel", onWheel, { passive: false });
      canvas.addEventListener("click", onClick);
      window.addEventListener("resize", this.__qchatScheduleDraw);
      this.__qchatCleanup = function () {
        if (state.drawTimer !== null) clearTimeout(state.drawTimer);
        window.removeEventListener("resize", self.__qchatScheduleDraw);
      };
      this.__qchatDescribe = function () {
        var size = view();
        return { tag: "map", width: canvas.width, height: canvas.height, cssWidth: size.width, cssHeight: size.height };
      };
      function includePoints(points, padding) {
        if (points.length === 0) return;
        var minLatitude = 90;
        var maxLatitude = -90;
        var minLongitude = 180;
        var maxLongitude = -180;
        for (var index = 0; index < points.length; index += 1) {
          var point = points[index] || {};
          var latitude = Number(point.latitude);
          var longitude = Number(point.longitude);
          if (!isFinite(latitude) || !isFinite(longitude)) continue;
          if (latitude < minLatitude) minLatitude = latitude;
          if (latitude > maxLatitude) maxLatitude = latitude;
          if (longitude < minLongitude) minLongitude = longitude;
          if (longitude > maxLongitude) maxLongitude = longitude;
        }
        if (minLatitude > maxLatitude) return;
        state.center.latitude = (minLatitude + maxLatitude) / 2;
        state.center.longitude = (minLongitude + maxLongitude) / 2;
        var size = view();
        var pad = padding.length > 0 ? Number(padding[0]) || 0 : 0;
        var availableWidth = Math.max(1, size.width - pad * 2);
        var availableHeight = Math.max(1, size.height - pad * 2);
        var spanX = (maxLongitude - minLongitude) / 360 * MAP_TILE_SIZE;
        var spanY = Math.abs(mapLatToY(maxLatitude, 0) - mapLatToY(minLatitude, 0));
        var zoomX = spanX > 0 ? Math.log(availableWidth / spanX) / Math.LN2 : 20;
        var zoomY = spanY > 0 ? Math.log(availableHeight / spanY) / Math.LN2 : 20;
        state.zoom = clamp(Math.min(zoomX, zoomY), numberAttr(self, "min-scale", 3), numberAttr(self, "max-scale", 20));
        draw();
      }
      this.__qchatCommand = function (command, params) {
        var data = params || {};
        if (command === "getCenterLocation") {
          return Promise.resolve({ latitude: state.center.latitude, longitude: state.center.longitude });
        }
        if (command === "moveToLocation") {
          if (typeof data.latitude === "number" && typeof data.longitude === "number") {
            state.center.latitude = data.latitude;
            state.center.longitude = data.longitude;
          }
          draw();
          return Promise.resolve({ latitude: state.center.latitude, longitude: state.center.longitude });
        }
        if (command === "getScale") return Promise.resolve({ scale: state.zoom });
        if (command === "getRegion") {
          var size = view();
          var origin = world();
          var northWest = toLatLng(0, 0, size, origin);
          var southEast = toLatLng(size.width, size.height, size, origin);
          return Promise.resolve({
            southwest: { latitude: southEast.latitude, longitude: northWest.longitude },
            northeast: { latitude: northWest.latitude, longitude: southEast.longitude }
          });
        }
        if (command === "includePoints") {
          includePoints(Array.isArray(data.points) ? data.points : [], Array.isArray(data.padding) ? data.padding : []);
          return Promise.resolve({});
        }
        if (command === "translateMarker") {
          var destination = data.destination || {};
          state.overrides[String(data.markerId)] = {
            latitude: Number(destination.latitude) || 0,
            longitude: Number(destination.longitude) || 0
          };
          draw();
          return Promise.resolve({});
        }
        if (command === "setCenterOffset") {
          var offset = Array.isArray(data.offset) ? data.offset : [0, 0];
          state.offset = { x: Number(offset[0]) || 0, y: Number(offset[1]) || 0 };
          draw();
          return Promise.resolve({});
        }
        if (command === "getRotate") return Promise.resolve({ rotate: 0 });
        if (command === "getSkew") return Promise.resolve({ skew: 0 });
        return Promise.reject({ code: "MAP_UNKNOWN_COMMAND", message: "Unknown map command " + command });
      };
    },
    function () {
      var state = this.__qchatMapState;
      if (!state) return;
      var latitude = numberAttr(this, "latitude", state.center.latitude);
      var longitude = numberAttr(this, "longitude", state.center.longitude);
      if (this.__qchatLatitude !== latitude || this.__qchatLongitude !== longitude) {
        this.__qchatLatitude = latitude;
        this.__qchatLongitude = longitude;
        state.center.latitude = latitude;
        state.center.longitude = longitude;
      }
      var scale = clamp(
        numberAttr(this, "scale", state.zoom),
        numberAttr(this, "min-scale", 3),
        numberAttr(this, "max-scale", 20)
      );
      if (this.__qchatScale !== scale) {
        this.__qchatScale = scale;
        state.zoom = scale;
      }
      this.__qchatScheduleDraw();
    }
  );

  // Offscreen canvases live outside the page tree; the view client asks for one
  // by target key and drives it with the same canvas commands a wx-canvas uses.
  window.__qchatOffscreenCanvas = function (key, width, height) {
    var canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(Number(width) || 1));
    canvas.height = Math.max(1, Math.round(Number(height) || 1));
    var element = {
      __qchatCanvas: canvas,
      __qchatFont: "10px sans-serif",
      __qchatExplicit: true,
      __qchatKey: key
    };
    element.__qchatCommand = function (command, params) {
      var data = params || {};
      if (command === "draw") return canvasDraw(element, canvas, data.actions);
      if (command === "export") return canvasExport(canvas, data);
      if (command === "read") return canvasRead(canvas, data);
      if (command === "write") return canvasWrite(canvas, data);
      if (command === "image") return canvasLoadImage(data);
      if (command === "resize") {
        var nextWidth = Number(data.width);
        var nextHeight = Number(data.height);
        if (!isFinite(nextWidth) || !isFinite(nextHeight) || nextWidth <= 0 || nextHeight <= 0) {
          return Promise.reject({ code: "CANVAS_INVALID_SIZE", message: "width and height must be positive." });
        }
        canvas.width = Math.max(1, Math.round(nextWidth));
        canvas.height = Math.max(1, Math.round(nextHeight));
        return Promise.resolve({ width: canvas.width, height: canvas.height });
      }
      return Promise.reject({ code: "CANVAS_UNKNOWN_COMMAND", message: "Unknown offscreen canvas command " + command });
    };
    return element;
  };

  define("wx-view", View);
  define("wx-text", Text);
  define("wx-image", Image);
  define("wx-button", Button);
  define("wx-input", Input);
  define("wx-scroll-view", ScrollView);
  define("wx-navigation-bar", NavigationBar);
  define("wx-textarea", Textarea);
  define("wx-checkbox", Checkbox);
  define("wx-checkbox-group", CheckboxGroup);
  define("wx-radio", Radio);
  define("wx-radio-group", RadioGroup);
  define("wx-switch", Switch);
  define("wx-slider", Slider);
  define("wx-picker", Picker);
  define("wx-label", Label);
  define("wx-picker-view", PickerView);
  define("wx-picker-view-column", PickerViewColumn);
  define("wx-editor", Editor);
  define("wx-form", Form);
  define("wx-rich-text", RichText);
  define("wx-progress", Progress);
  define("wx-icon", Icon);
  define("wx-open-data", OpenData);
  define("wx-swiper", Swiper);
  define("wx-swiper-item", SwiperItem);
  define("wx-movable-area", MovableArea);
  define("wx-movable-view", MovableView);
  define("wx-cover-view", CoverView);
  define("wx-cover-image", CoverImage);
  define("wx-match-media", MatchMedia);
  define("wx-page-container", PageContainer);
  define("wx-tab-bar", TabBar);
  define("wx-navigator", Navigator);
  define("wx-page-meta", PageMeta);
  define("wx-video", Video);
  define("wx-canvas", Canvas);
  define("wx-camera", Camera);
  define("wx-map", Map);
})();
`;
