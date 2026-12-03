/**
 * Component contract (specification section 7).
 *
 * Every in-page component is a web component drawn by the View Runtime. The
 * registry below is the single list the compiler, the renderer and the
 * compatibility matrix share.
 */

export const COMPONENTS_VERSION = 1 as const;

export const COMPONENT_PRIORITIES = ["P0", "P1", "P2"] as const;
export type ComponentPriority = (typeof COMPONENT_PRIORITIES)[number];

export const COMPONENT_STATUSES = ["Not started", "Supported", "Partial", "Unsupported", "Experimental"] as const;
export type ComponentStatus = (typeof COMPONENT_STATUSES)[number];

export interface ComponentDefinition {
  /** WeChat component name, without the `wx-` prefix. */
  name: string;
  priority: ComponentPriority;
  status: ComponentStatus;
  /** Event names the component emits (WeChat `bind*` names). */
  events: readonly string[];
  /** Attributes/properties accepted by the component. */
  properties: readonly string[];
  /** True when the component is drawn inside the View Runtime WebView. */
  inPage: true;
}

/**
 * How much of a component actually works, kept separate from the registry
 * entry. The compiler accepting a property only means the build will not
 * reject it; `implementation` is the claim the View Runtime can keep.
 *
 * - `supported`: drawn and exercised by the runtime tests.
 * - `partial`: drawn, with a documented difference from WeChat.
 * - `recognized`: the compiler accepts the tag/property, the runtime is
 *   incomplete.
 * - `unsupported`: refused by the compiler.
 */
export const IMPLEMENTATION_STATUSES = ["supported", "partial", "recognized", "unsupported"] as const;
export type ImplementationStatus = (typeof IMPLEMENTATION_STATUSES)[number];

export interface ComponentImplementation {
  status: ImplementationStatus;
  /** What the runtime actually does, in one sentence. */
  notes: string;
  /** Properties that behave differently from WeChat, with the reason. */
  partialProperties?: Readonly<Record<string, string>>;
}

export const COMPONENT_REGISTRY: readonly ComponentDefinition[] = [
  { name: "view", priority: "P0", status: "Supported", events: [], properties: ["hover-class", "hover-stop-propagation", "hover-start-time", "hover-stay-time", "animation"], inPage: true },
  { name: "text", priority: "P0", status: "Supported", events: [], properties: ["selectable", "user-select", "space", "decode"], inPage: true },
  { name: "image", priority: "P0", status: "Supported", events: ["error", "load"], properties: ["src", "mode", "lazy-load", "show-menu-by-longpress", "webp"], inPage: true },
  { name: "button", priority: "P0", status: "Supported", events: ["tap", "longpress", "touchstart", "touchmove", "touchend"], properties: ["size", "type", "plain", "disabled", "loading", "form-type", "open-type", "hover-class", "hover-start-time", "hover-stay-time", "hover-stop-propagation", "session-from", "send-message-title", "send-message-path", "show-message-card", "lang", "app-parameter"], inPage: true },
  { name: "input", priority: "P0", status: "Supported", events: ["input", "focus", "blur", "confirm", "keyboardheightchange"], properties: ["value", "type", "password", "placeholder", "placeholder-style", "placeholder-class", "name", "disabled", "maxlength", "focus", "auto-focus", "confirm-type", "confirm-hold", "cursor-spacing", "adjust-position", "hold-keyboard", "selection-start", "selection-end"], inPage: true },
  { name: "scroll-view", priority: "P0", status: "Supported", events: ["scroll", "scrolltoupper", "scrolltolower", "refresherpulling", "refresherrefresh", "refresherrestore", "refresherabort"], properties: ["scroll-x", "scroll-y", "upper-threshold", "lower-threshold", "scroll-top", "scroll-left", "enhanced", "show-scrollbar", "enable-flex", "scroll-with-animation", "bounces", "enable-back-to-top", "scroll-anchoring", "fast-deceleration", "scroll-into-view", "refresher-enabled", "refresher-threshold", "refresher-default-style", "refresher-background", "refresher-triggered"], inPage: true },
  { name: "textarea", priority: "P1", status: "Experimental", events: ["input", "focus", "blur", "confirm", "linechange"], properties: ["value", "placeholder", "placeholder-style", "placeholder-class", "name", "disabled", "maxlength", "auto-height", "fixed", "show-confirm-bar", "cursor-spacing", "disable-default-padding", "confirm-type", "selection-start", "selection-end"], inPage: true },
  { name: "label", priority: "P1", status: "Experimental", events: [], properties: ["for"], inPage: true },
  { name: "checkbox", priority: "P1", status: "Experimental", events: ["change"], properties: ["value", "checked", "disabled", "color"], inPage: true },
  { name: "checkbox-group", priority: "P1", status: "Experimental", events: ["change"], properties: ["name"], inPage: true },
  { name: "radio", priority: "P1", status: "Experimental", events: ["change"], properties: ["value", "checked", "disabled", "color"], inPage: true },
  { name: "radio-group", priority: "P1", status: "Experimental", events: ["change"], properties: ["name"], inPage: true },
  { name: "switch", priority: "P1", status: "Experimental", events: ["change"], properties: ["checked", "disabled", "type", "color"], inPage: true },
  { name: "slider", priority: "P1", status: "Experimental", events: ["change", "changing"], properties: ["value", "min", "max", "step", "disabled", "activeColor", "backgroundColor", "block-size", "block-color", "show-value"], inPage: true },
  { name: "picker", priority: "P1", status: "Partial", events: ["change", "cancel", "columnchange"], properties: ["mode", "range", "range-key", "value", "start", "end", "disabled", "fields", "custom-item"], inPage: true },
  { name: "picker-view", priority: "P1", status: "Experimental", events: ["change", "pickstart", "pickend"], properties: ["value", "indicator-style", "indicator-class", "mask-style", "mask-class", "immediate-change"], inPage: true },
  { name: "picker-view-column", priority: "P1", status: "Experimental", events: [], properties: [], inPage: true },
  { name: "editor", priority: "P1", status: "Experimental", events: ["ready", "input", "statuschange"], properties: ["placeholder", "read-only", "show-img-size", "show-img-toolbar", "show-img-resize", "focus", "maxlength", "auto-height", "fixed", "show-confirm-bar", "cursor-spacing", "disable-default-padding"], inPage: true },
  { name: "form", priority: "P1", status: "Experimental", events: ["submit", "reset"], properties: ["report-submit"], inPage: true },
  { name: "rich-text", priority: "P1", status: "Experimental", events: [], properties: ["nodes", "space", "user-select"], inPage: true },
  { name: "progress", priority: "P1", status: "Experimental", events: ["activeend"], properties: ["percent", "show-info", "stroke-width", "border-radius", "font-size", "color", "activeColor", "backgroundColor", "active", "active-mode", "duration"], inPage: true },
  { name: "icon", priority: "P1", status: "Experimental", events: [], properties: ["type", "size", "color"], inPage: true },
  { name: "open-data", priority: "P1", status: "Experimental", events: [], properties: ["type", "lang", "default-text", "default-avatar"], inPage: true },
  { name: "swiper", priority: "P1", status: "Experimental", events: ["change", "transition", "animationfinish"], properties: ["indicator-dots", "indicator-color", "indicator-active-color", "autoplay", "current", "interval", "duration", "circular", "vertical", "previous-margin", "next-margin", "display-multiple-items", "easing-function", "skip-hidden-unit-nodes"], inPage: true },
  { name: "swiper-item", priority: "P1", status: "Experimental", events: [], properties: ["item-id"], inPage: true },
  { name: "movable-area", priority: "P1", status: "Experimental", events: [], properties: ["scale-area"], inPage: true },
  { name: "movable-view", priority: "P1", status: "Experimental", events: ["change", "scale", "htouchmove", "vtouchmove"], properties: ["direction", "inertia", "out-of-bounds", "x", "y", "damping", "friction", "disabled", "scale", "scale-min", "scale-max", "scale-value", "animation"], inPage: true },
  { name: "cover-view", priority: "P1", status: "Experimental", events: [], properties: ["scroll-top"], inPage: true },
  { name: "cover-image", priority: "P1", status: "Experimental", events: ["load", "error"], properties: ["src"], inPage: true },
  { name: "match-media", priority: "P1", status: "Experimental", events: [], properties: ["min-width", "max-width", "min-height", "max-height", "width", "height", "orientation"], inPage: true },
  { name: "page-container", priority: "P1", status: "Experimental", events: ["beforeenter", "enter", "afterenter", "beforeleave", "leave", "afterleave", "clickoverlay"], properties: ["show", "duration", "position", "round", "overlay", "close-on-slide-down", "overlay-style", "custom-style", "z-index"], inPage: true },
  { name: "tab-bar", priority: "P1", status: "Experimental", events: ["change", "tap"], properties: ["items", "selected", "color", "selected-color", "background-color", "border-style"], inPage: true },
  { name: "navigator", priority: "P1", status: "Partial", events: ["success", "fail", "complete"], properties: ["url", "open-type", "delta", "target", "app-id", "path", "extra-data", "version", "hover-class", "hover-stop-propagation", "hover-start-time", "hover-stay-time"], inPage: true },
  { name: "page-meta", priority: "P1", status: "Partial", events: [], properties: ["background-color", "background-text-style", "navigation-bar-background-color", "navigation-bar-title-text", "navigation-bar-text-style", "navigation-style", "page-style", "root-font-size"], inPage: true },
  { name: "navigation-bar", priority: "P1", status: "Partial", events: ["navback"], properties: ["title", "back", "color", "background", "loading", "front-color", "background-color", "home-button"], inPage: true },
  { name: "video", priority: "P2", status: "Partial", events: ["play", "pause", "ended", "timeupdate", "error", "fullscreenchange"], properties: ["src", "controls", "autoplay", "loop", "muted", "poster", "object-fit", "show-fullscreen-btn", "show-play-btn", "show-center-play-btn", "show-progress", "show-mute-btn", "enable-danmu", "danmu-btn", "danmu-list", "initial-time", "play-btn-position"], inPage: true },
  { name: "canvas", priority: "P2", status: "Partial", events: ["touchstart", "touchmove", "touchend", "touchcancel", "longtap", "error"], properties: ["type", "canvas-id", "disable-scroll", "hidpi"], inPage: true },
  { name: "map", priority: "P2", status: "Partial", events: ["markertap", "labeltap", "controltap", "callouttap", "updated", "regionchange", "poitap", "anchorpointtap", "tap"], properties: ["longitude", "latitude", "scale", "min-scale", "max-scale", "markers", "covers", "polyline", "circles", "controls", "include-points", "show-location", "polygons", "subkey", "layer-style", "rotate", "skew", "enable-3D", "show-compass", "show-scale", "enable-overlooking", "enable-zoom", "enable-scroll", "enable-rotate", "enable-satellite", "enable-traffic", "enable-poi", "enable-building", "setting"], inPage: true },
  { name: "camera", priority: "P2", status: "Partial", events: ["error", "stop", "initdone", "scancode"], properties: ["mode", "device-position", "flash", "frame-size", "resolution"], inPage: true },
] as const;

/** Components that are drawn by the host, not the View Runtime. */
export const HOST_COMPONENTS = ["navigationBar", "tabBar", "capsule"] as const;

export function componentByName(name: string): ComponentDefinition | undefined {
  return COMPONENT_REGISTRY.find((component) => component.name === name);
}

/** True when the component belongs to a priority the given milestone must ship. */
export function componentsForPriority(priority: ComponentPriority): ComponentDefinition[] {
  return COMPONENT_REGISTRY.filter((component) => component.priority === priority);
}

/** A build tool reports a component it does not implement, never ignores it. */
export function isImplementedComponent(name: string): boolean {
  const component = componentByName(name);
  return component !== undefined && component.status === "Supported";
}

/**
 * What the View Runtime actually draws, per component. This is the list the
 * compatibility report and the runtime tests are checked against; it is
 * deliberately separate from `COMPONENT_REGISTRY`, because "the compiler
 * accepts the attribute" and "the attribute does something" are different
 * claims.
 */
export const COMPONENT_IMPLEMENTATION: Readonly<Record<string, ComponentImplementation>> = {
  view: { status: "supported", notes: "Block box; hover-class with start/stay timings." },
  text: { status: "supported", notes: "Inline text; decode, space and selectable." },
  image: { status: "supported", notes: "scaleToFill/aspectFit/aspectFill/widthFix, lazy-load, load/error." },
  button: { status: "supported", notes: "size, type, plain, disabled, loading; form-type submit/reset." },
  input: {
    status: "supported",
    notes: "value, type, password, maxlength, focus, confirm-type, name and the keyboard hints reflected on the input.",
    partialProperties: {
      "placeholder-style":
        "The WebView input draws the placeholder with the page's own colour, so the style is reflected but not painted.",
      "cursor-spacing": "The WebView owns the keyboard inset; the value is reflected but not applied.",
      "adjust-position": "The WebView owns the keyboard inset; the value is reflected but not applied.",
      "hold-keyboard": "The WebView owns the keyboard; the value is reflected but not applied.",
      "confirm-hold": "The WebView owns the keyboard; the value is reflected but not applied.",
    },
  },
  "scroll-view": {
    status: "supported",
    notes:
      "Native DOM scrolling in both axes, programmatic scroll with optional animation, " +
      "scroll-into-view, thresholds, flex layout, CSS bounce/anchoring, and a touch " +
      "pull-to-refresh driven by refresher-*.",
    partialProperties: {
      "enable-back-to-top":
        "The iOS status-bar tap is an OS gesture the DOM cannot observe; the element exposes scrollToTop() for the host instead.",
      "fast-deceleration":
        "Maps to -webkit-overflow-scrolling and overscroll-behavior; the WebView does not expose a deceleration rate.",
      "scroll-anchoring":
        "Maps to CSS overflow-anchor; WebViews without it keep the browser default.",
      enhanced:
        "Kept for compatibility; the DOM scroller is used whether or not it is set.",
    },
  },
  textarea: {
    status: "supported",
    notes: "value, placeholder, maxlength, auto-height, name and confirm-type; fixed is a no-op.",
    partialProperties: {
      "placeholder-style": "The WebView textarea draws its own placeholder; the style is reflected but not painted.",
      "show-confirm-bar": "The confirm bar is an iOS keyboard accessory; the value is reflected but not drawn.",
      "disable-default-padding": "The WebView textarea keeps its default padding; the value is reflected but not applied.",
      "cursor-spacing": "The WebView owns the keyboard inset; the value is reflected but not applied.",
    },
  },
  label: { status: "supported", notes: "Tapping the label activates the control named by its for attribute." },
  checkbox: { status: "supported", notes: "Native checkbox input; change detail {value: boolean}." },
  "checkbox-group": { status: "supported", notes: "Collects checked values; change detail {value: string[]}." },
  radio: { status: "supported", notes: "Native radio input; change detail {value: boolean}." },
  "radio-group": { status: "supported", notes: "Keeps one selection; change detail {value: string}." },
  switch: { status: "supported", notes: "Toggle button; checked, disabled, type, color." },
  slider: { status: "supported", notes: "Range input; changing on drag, change on release." },
  picker: {
    status: "partial",
    notes: "selector/date/time/datetime over native controls.",
    partialProperties: {
      mode: "multiSelector keeps one column and region is not implemented.",
      fields: "The native date input always exposes day granularity; fields is reflected but not applied.",
      "custom-item": "Region mode is not implemented, so the custom region row is not drawn.",
    },
  },
  "picker-view": {
    status: "partial",
    notes: "Scroll-snap columns with an indicator band; value drives the initial position and change reports the picked indexes.",
    partialProperties: {
      "indicator-style": "Only the height is used; the other declarations are ignored.",
      "mask-style": "The mask is drawn by the stylesheet, not from this value.",
    },
  },
  "picker-view-column": { status: "supported", notes: "A scroll-snap column inside its picker-view." },
  editor: {
    status: "partial",
    notes: "A contenteditable box with placeholder, read-only, maxlength, auto-height and ready/input/statuschange.",
    partialProperties: {
      "show-img-size": "Images can be pasted but the size overlay is not drawn.",
      "show-img-toolbar": "Images can be pasted but the toolbar is not drawn.",
      "show-img-resize": "Images can be pasted but the resize handles are not drawn.",
      "show-confirm-bar": "The confirm bar is an iOS keyboard accessory; the value is reflected but not drawn.",
    },
  },
  form: { status: "supported", notes: "Collects named controls on submit; report-submit is a no-op." },
  "rich-text": {
    status: "partial",
    notes:
      "Renders the nodes array or an HTML string through a tag/attribute whitelist " +
      "(script, iframe, style, event handlers and javascript: URLs are dropped).",
    partialProperties: {
      nodes:
        "The HTML-string form is sanitised to WeChat's tag subset; unsupported tags keep their text but lose their markup.",
    },
  },
  progress: {
    status: "supported",
    notes: "Track and bar with percent, stroke-width, border-radius, show-info, active stripes and the activeend event.",
  },
  icon: {
    status: "partial",
    notes: "Draws WeChat's nine icon types as inline SVG, so size and color apply.",
    partialProperties: {
      type: "The artwork is redrawn to match the WeChat glyphs, not copied; an unknown type draws nothing.",
    },
  },
  "open-data": {
    status: "partial",
    notes: "No WeChat user data exists in QChat, so the type selects a placeholder that honours default-text and default-avatar.",
    partialProperties: {
      type: "userNickName/userAvatarUrl render the declared defaults; there is no logged-in WeChat profile to show.",
    },
  },
  swiper: {
    status: "supported",
    notes:
      "CSS transform track with touch drag, autoplay, circular wrap, vertical mode, " +
      "previous/next margins, multiple visible items, easing functions, indicators and " +
      "change/transition/animationfinish.",
    partialProperties: {
      circular:
        "Wraps by animating across the track instead of cloning the first and last slide, so a wrap shows the intermediate slides.",
      "skip-hidden-unit-nodes": "Hidden items are excluded from navigation and indicators, not removed from the DOM.",
    },
  },
  "swiper-item": { status: "supported", notes: "Carries item-id and a flex-basis sized by the swiper." },
  "movable-area": { status: "supported", notes: "Positioned container that bounds its movable-view children." },
  "movable-view": {
    status: "supported",
    notes:
      "Touch/pointer dragging in four directions, out-of-bounds rubber band, inertia with " +
      "friction, damping, disabled, animated programmatic moves, pinch scale, change/scale " +
      "events.",
    partialProperties: {
      "scale-area": "The whole area is the pinch surface; a separate scale-area is not supported.",
    },
  },
  "cover-view": {
    status: "supported",
    notes:
      "A plain DOM box, so stacking, nesting and WXSS are ordinary CSS; scroll-top applies " +
      "to the element's own overflow, as in WeChat.",
  },
  "cover-image": { status: "supported", notes: "HTML img with load/error and package-relative src." },
  "match-media": {
    status: "supported",
    notes: "window.matchMedia over min/max width/height and orientation, reactive to changes.",
  },
  "page-container": {
    status: "supported",
    notes:
      "Fixed overlay with backdrop, five positions, round corners, slide-down close, " +
      "scroll locking and beforeenter/enter/afterenter/beforeleave/leave/afterleave/clickoverlay.",
    partialProperties: {
      "close-on-slide-down": "The container animates out and fires the leave events; the page still has to set show=false.",
      "custom-style": "Applied to the panel; a style string is parsed by the browser, not by WXSS.",
    },
  },
  "tab-bar": { status: "partial", notes: "Drawn from items; not a WeChat in-page component." },
  navigator: {
    status: "partial",
    notes:
      "A tappable block that routes url/open-type through the host navigation engine: " +
      "navigate, redirect, switchTab, reLaunch and navigateBack, with hover and rapid-tap de-duplication.",
    partialProperties: {
      target: "target=\"miniProgram\" has no second Mini App host in QChat; the tap fails with API_UNSUPPORTED.",
      success:
        "The tap result is real, but a successful navigation replaces the page tree, so the source page's success/complete DOM events cannot reach its handler. fail/complete do fire when the host refuses the navigation.",
    },
  },
  "navigation-bar": {
    status: "partial",
    notes:
      "Accepted inside <page-meta>; title, front-color, background-color and loading are forwarded to the host system UI. " +
      "QChat has no in-page title bar, so the element itself draws nothing.",
    partialProperties: {
      title: "The host has no title bar to draw (ADR 041); the value is forwarded for the system chrome.",
      "front-color": "Mapped to the status-bar icon brightness; there is no navigation bar to paint.",
      "background-color": "Mapped to the status-bar background; there is no navigation bar to paint.",
      back: "There is no in-page back button; the host/OS owns back navigation.",
      "home-button": "There is no in-page home button; the value is accepted but not drawn.",
    },
  },
  "page-meta": {
    status: "partial",
    notes:
      "Page background, page-style, root-font-size, background-text-style and navigation-style are applied " +
      "to the document; navigation-bar-* is forwarded to the host system UI instead of drawing a title bar.",
    partialProperties: {
      "navigation-bar-title-text": "QChat has no in-page title bar (ADR 041); the value reaches the host but is not drawn.",
      "navigation-bar-background-color": "The host maps it to the status bar colour; there is no navigation bar to paint.",
      "navigation-bar-text-style": "The host maps it to the status bar icon brightness; there is no navigation bar to paint.",
      "navigation-style": "Both values keep QChat's title-bar-free chrome; the attribute is reflected for CSS and the host.",
      "background-text-style": "There is no pull-down loading area to tint; the value is reflected as a document attribute.",
    },
  },
  video: {
    status: "partial",
    notes: "HTML video with packaged src/poster; network and data: sources are refused.",
    partialProperties: {
      src: "Only package assets play; a remote source emits error because the host blocks it.",
    },
  },
  canvas: {
    status: "partial",
    notes:
      "A real HTML canvas with the 2D context, DPR sizing, a Mini Program CanvasContext " +
      "adapter and PNG export; drawing commands arrive over the view command channel.",
    partialProperties: {
      type: "Only type=\"2d\" is drawn; a webgl canvas is refused with an error event.",
      hidpi: "The device pixel ratio is always applied; the attribute is reflected but does not change the scale.",
    },
  },
  map: {
    status: "partial",
    notes:
      "An interactive Mercator map surface with pan, pinch zoom, markers, polylines, polygons, " +
      "circles, regionchange/markertap and MapContext commands, drawn through a provider adapter.",
    partialProperties: {
      subkey:
        "No online tile provider is configured, so the subkey is reflected but never used to fetch tiles.",
      "layer-style": "The built-in vector adapter ignores the provider layer style.",
      controls: "Control icons are parsed but not drawn; use markers or page buttons instead.",
      "enable-satellite": "Satellite imagery needs a network tile provider; the built-in adapter draws vectors only.",
      "enable-traffic": "Traffic needs a network tile provider; the built-in adapter draws vectors only.",
    },
  },
  camera: {
    status: "partial",
    notes:
      "getUserMedia preview with front/rear selection, flash and resolution hints, lifecycle " +
      "pause/resume, takePhoto and the camera events; an unavailable device reports an error.",
    partialProperties: {
      mode: "mode=\"scanCode\" reports an error because barcode detection is not part of the WebView surface.",
      "frame-size": "The browser chooses the frame rate; the value is reflected but not applied.",
      resolution: "The requested size is a hint; the camera may return a different resolution.",
    },
  },
};

/** The implementation claim for a component, or `undefined` when unlisted. */
export function componentImplementation(name: string): ComponentImplementation | undefined {
  return COMPONENT_IMPLEMENTATION[name];
}
