import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { COMPONENT_REGISTRY, IMPLEMENTATION_STATUSES, componentImplementation, type RenderNode, type ViewEvent } from "@qchat/miniapp-contracts";
import {
  COMPONENTS_SOURCE,
  WEB_COMPONENTS,
  createViewRenderer,
  imageEventDetail,
  inputEventDetail,
  p0ComponentsCovered,
  p1ComponentsCovered,
  p2ComponentsAccountedFor,
  scrollEventDetail,
  webComponentByName,
  webComponentByTag,
} from "../src/index.js";
import { ShimEvent, createDomShim, type DomShim } from "./dom-shim.js";
import { FakeDomAdapter } from "./fake-dom.js";

interface ComponentHarness {
  shim: DomShim;
  make(tag: string, attrs?: Record<string, string>): any;
}

function setup(): ComponentHarness {
  const shim = createDomShim();
  vm.runInContext(COMPONENTS_SOURCE, vm.createContext(shim.context));
  return {
    shim,
    make(tag, attrs = {}) {
      const ctor = shim.customElements.get(tag);
      assert.ok(ctor, `${tag} is not registered`);
      const element: any = new ctor();
      for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
      element.connectedCallback();
      return element;
    },
  };
}

/** Values built inside the `vm` context are cross-realm; compare JSON data. */
function plain(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

/** The `detail` of a dispatched event, typed for assertions. */
function detailOf(event: ShimEvent | undefined): Record<string, any> {
  return (event?.detail ?? {}) as Record<string, any>;
}

test("every P0 registry component has a matching web component", () => {
  assert.equal(p0ComponentsCovered(), true);
  for (const definition of COMPONENT_REGISTRY.filter((component) => component.priority === "P0")) {
    const web = webComponentByName(definition.name);
    assert.ok(web, `${definition.name} has no web component`);
    assert.equal(web.tag, `wx-${definition.name}`);
    assert.deepEqual([...web.observedAttributes], [...definition.properties]);
    assert.deepEqual([...web.events], [...definition.events]);
  }
});

test("every P1 registry component has a matching web component", () => {
  assert.equal(p1ComponentsCovered(), true);
  for (const definition of COMPONENT_REGISTRY.filter((component) => component.priority === "P1")) {
    const web = webComponentByName(definition.name);
    assert.ok(web, `${definition.name} has no web component`);
    assert.equal(web.tag, `wx-${definition.name}`);
    assert.deepEqual([...web.observedAttributes], [...definition.properties]);
    assert.deepEqual([...web.events], [...definition.events]);
  }
});

test("every P2 component is either drawn or explicitly unsupported", () => {
  assert.equal(p2ComponentsAccountedFor(), true);
  for (const definition of COMPONENT_REGISTRY.filter((component) => component.priority === "P2")) {
    const web = webComponentByName(definition.name);
    if (definition.status === "Unsupported") {
      assert.equal(web, undefined, `${definition.name} must not have a web component`);
      continue;
    }
    assert.ok(web, `${definition.name} has no web component`);
    assert.equal(web.tag, `wx-${definition.name}`);
    assert.deepEqual([...web.observedAttributes], [...definition.properties]);
    assert.deepEqual([...web.events], [...definition.events]);
  }
});

test("web component tags are unique and prefixed", () => {
  const tags = WEB_COMPONENTS.map((component) => component.tag);
  assert.equal(new Set(tags).size, tags.length);
  for (const tag of tags) {
    assert.match(tag, /^wx-[a-z-]+$/);
    assert.equal(webComponentByTag(tag)?.tag, tag);
  }
  assert.equal(webComponentByName("navigation-bar")?.tag, "wx-navigation-bar");
  assert.equal(webComponentByName("textarea")?.tag, "wx-textarea");
  assert.equal(webComponentByName("checkbox-group")?.tag, "wx-checkbox-group");
});

test("COMPONENTS_SOURCE registers every web component and is idempotent", () => {
  const shim = createDomShim();
  const context = vm.createContext(shim.context);
  vm.runInContext(COMPONENTS_SOURCE, context);
  for (const definition of WEB_COMPONENTS) {
    assert.ok(shim.customElements.get(definition.tag), `${definition.tag} is not registered`);
  }
  // Loading the bootstrap twice must not throw on a duplicate definition.
  vm.runInContext(COMPONENTS_SOURCE, context);
});

test("every web component keeps its shadow stylesheet after it is built", () => {
  // Each component replaces its shadow content with `root.innerHTML` in
  // `build`, so a stylesheet appended before the build would be dropped and the
  // `:host` rules would never apply: `wx-view` stayed inline, the page's
  // padding was ignored and `.tile { width: 48.5% }` wrapped to one column
  // (STATUS.md §22.32).
  const { make } = setup();
  for (const definition of WEB_COMPONENTS) {
    const element = make(definition.tag);
    const root = element.shadowRoot;
    assert.ok(root, `${definition.tag} has no shadow root`);
    const styles = root.childNodes.filter((node: any) => node.tagName === "style");
    assert.equal(styles.length, 1, `${definition.tag} lost its stylesheet while building`);
    assert.match(
      styles[0].textContent,
      /:host\{/,
      `${definition.tag} kept a stylesheet without its :host rules`,
    );
  }
});

test("a wx-view is a block box and a wx-text is inline", () => {
  const { make } = setup();
  const styles = (tag: string): string =>
    make(tag)
      .shadowRoot.childNodes.filter((node: any) => node.tagName === "style")
      .map((node: any) => node.textContent)
      .join("");
  assert.match(styles("wx-view"), /:host\{display:block;box-sizing:border-box\}/);
  assert.match(styles("wx-text"), /:host\{display:inline/);
});

test("the bootstrap has no bridge, network or storage access", () => {
  assert.doesNotMatch(COMPONENTS_SOURCE, /\bfetch\s*\(|XMLHttpRequest|WebSocket|localStorage|__qchatCall|__qchatResponse/);
});

test("view renders a slot and applies hover-class on touch", () => {
  const { shim, make } = setup();
  const element = make("wx-view", { "hover-class": "pressed", "hover-start-time": "0" });
  assert.ok(element.shadowRoot.querySelector("slot"));
  element.dispatchEvent(new ShimEvent("touchstart"));
  shim.runTimers();
  assert.equal(element.classList.contains("pressed"), true);
  element.dispatchEvent(new ShimEvent("touchend"));
  shim.runTimers();
  assert.equal(element.classList.contains("pressed"), false);
});

test("view ignores hover on a disabled element", () => {
  const { shim, make } = setup();
  const element = make("wx-view", { "hover-class": "pressed", disabled: "" });
  element.dispatchEvent(new ShimEvent("touchstart"));
  shim.runTimers();
  assert.equal(element.classList.contains("pressed"), false);
});

test("text decodes entities and applies space modes to its light DOM", () => {
  const { shim, make } = setup();
  const element = make("wx-text", { decode: "true", space: "nbsp" });
  const node = shim.text("a &amp; b");
  element.appendChild(node);
  element.connectedCallback();
  assert.equal(node.nodeValue, "a\u00a0&\u00a0b");
});

test("image reflects src, mode and lazy-load, then emits load", () => {
  const { make } = setup();
  const element = make("wx-image", { src: "https://cdn.test/a.png", mode: "aspectFit", "lazy-load": "true" });
  const image = element.__qchatImage;
  assert.equal(image.getAttribute("src"), "https://cdn.test/a.png");
  assert.equal(image.style.objectFit, "contain");
  assert.equal(image.loading, "lazy");
  image.naturalWidth = 12;
  image.naturalHeight = 8;
  image.dispatchEvent(new ShimEvent("load"));
  const event = element.dispatched.find((entry: ShimEvent) => entry.type === "load");
  assert.deepEqual({ ...event?.detail }, { width: 12, height: 8 });
});

test("image emits error when the source fails", () => {
  const { make } = setup();
  const element = make("wx-image", { src: "https://cdn.test/missing.png" });
  element.__qchatImage.dispatchEvent(new ShimEvent("error"));
  const event = element.dispatched.find((entry: ShimEvent) => entry.type === "error");
  assert.match(String(event?.detail.errMsg), /image load failed/);
});

test("button reflects attributes and emits tap with coordinates", () => {
  const { make } = setup();
  const element = make("wx-button", { type: "primary", size: "mini", loading: "true" });
  const button = element.__qchatButton;
  assert.equal(button.dataset.type, "primary");
  assert.equal(button.dataset.size, "mini");
  assert.equal(button.dataset.loading, "true");
  assert.equal(button.getAttribute("aria-busy"), "true");
  button.dispatchEvent(new ShimEvent("click", { clientX: 7, clientY: 9 }));
  const tap = element.dispatched.find((entry: ShimEvent) => entry.type === "tap");
  assert.deepEqual({ ...tap?.detail }, { x: 7, y: 9 });
});

test("button does not emit tap while disabled", () => {
  const { make } = setup();
  const element = make("wx-button", { disabled: "" });
  element.__qchatButton.dispatchEvent(new ShimEvent("click"));
  assert.equal(element.dispatched.some((entry: ShimEvent) => entry.type === "tap"), false);
});

test("input reflects value, type, placeholder and emits input detail", () => {
  const { make } = setup();
  const element = make("wx-input", {
    value: "hi",
    type: "number",
    placeholder: "Name",
    "confirm-type": "search",
    maxlength: "10",
  });
  const input = element.__qchatInput;
  assert.equal(input.type, "text");
  assert.equal(input.value, "hi");
  assert.equal(input.placeholder, "Name");
  assert.equal(input.getAttribute("enterkeyhint"), "search");
  assert.equal(input.maxLength, 10);
  input.value = "hello";
  input.selectionStart = 2;
  input.dispatchEvent(new ShimEvent("input"));
  const event = element.dispatched.find((entry: ShimEvent) => entry.type === "input");
  assert.deepEqual({ ...event?.detail }, { value: "hello", cursor: 2, keyCode: 0 });
});

test("input password mode wins over type and emits confirm on Enter", () => {
  const { make } = setup();
  const element = make("wx-input", { password: "true", type: "text" });
  const input = element.__qchatInput;
  assert.equal(input.type, "password");
  input.value = "secret";
  input.dispatchEvent(new ShimEvent("keydown", { key: "Enter" }));
  const confirm = element.dispatched.find((entry: ShimEvent) => entry.type === "confirm");
  assert.deepEqual({ ...confirm?.detail }, { value: "secret" });
});

test("scroll-view applies axes, scroll position and emits scroll details", () => {
  const { make } = setup();
  const element = make("wx-scroll-view", {
    "scroll-y": "true",
    "scroll-top": "12",
    "upper-threshold": "0",
    "lower-threshold": "0",
  });
  const scroller = element.__qchatScroller;
  assert.equal(scroller.dataset.y, "true");
  assert.equal(scroller.dataset.x, "false");
  assert.equal(scroller.scrollTop, 12);
  scroller.scrollHeight = 100;
  scroller.clientHeight = 50;
  scroller.scrollTop = 60;
  scroller.dispatchEvent(new ShimEvent("scroll"));
  const event = element.dispatched.find((entry: ShimEvent) => entry.type === "scroll");
  assert.equal(event?.detail.scrollTop, 60);
  assert.equal(event?.detail.scrollHeight, 100);
  assert.equal(event?.detail.deltaY, 60);
  assert.ok(element.dispatched.some((entry: ShimEvent) => entry.type === "scrolltolower"));
});

test("navigation-bar reflects title, back, colors and emits navback", () => {
  const { make } = setup();
  const element = make("wx-navigation-bar", {
    title: "Notes",
    back: "true",
    color: "#123456",
    background: "#ffffff",
  });
  assert.equal(element.shadowRoot.querySelector(".title").textContent, "Notes");
  assert.equal(element.shadowRoot.querySelector(".back").hidden, false);
  assert.equal(element.style.color, "#123456");
  assert.equal(element.style.background, "#ffffff");
  element.shadowRoot.querySelector(".back").dispatchEvent(new ShimEvent("click"));
  assert.ok(element.dispatched.some((entry: ShimEvent) => entry.type === "navback"));
});

test("navigation-bar hides the back button when back is false", () => {
  const { make } = setup();
  const element = make("wx-navigation-bar", { title: "Home" });
  assert.equal(element.shadowRoot.querySelector(".back").hidden, true);
  assert.equal(element.shadowRoot.querySelector(".spinner").hidden, true);
});

test("the renderer creates every P0 element and forwards its events", () => {
  const dom = new FakeDomAdapter();
  const events: ViewEvent[] = [];
  const view = createViewRenderer(dom, { onEvent: (event) => events.push(event) });
  const p0 = COMPONENT_REGISTRY.filter((component) => component.priority === "P0");
  const children: RenderNode[] = p0.map((component) => ({
    type: "element",
    tag: `wx-${component.name}`,
    props: {},
    events: component.events.length > 0 ? { [component.events[0]]: { handler: `on_${component.name}` } } : undefined,
    children: [],
  }));
  view.render({ type: "element", tag: "wx-view", props: { class: "page" }, children });
  for (const component of p0) {
    assert.ok(dom.createdTags.includes(`wx-${component.name}`), `${component.name} was not created`);
  }
  dom.dispatch(dom.handleForTag("wx-button"), "tap", { x: 1, y: 2 });
  assert.equal(events.length, 1);
  assert.equal(events[0].handler, "on_button");
  assert.deepEqual(events[0].detail, { x: 1, y: 2 });
});

test("event detail helpers match the documented shapes", () => {
  assert.deepEqual(inputEventDetail("abc"), { value: "abc", cursor: 3, keyCode: 0 });
  assert.deepEqual(inputEventDetail("abc", 0, 13), { value: "abc", cursor: 0, keyCode: 13 });
  assert.deepEqual(
    scrollEventDetail({ scrollTop: 1, scrollLeft: 2, scrollHeight: 3, scrollWidth: 4 }),
    { scrollTop: 1, scrollLeft: 2, scrollHeight: 3, scrollWidth: 4, deltaX: 0, deltaY: 0 },
  );
  assert.deepEqual(
    scrollEventDetail({ scrollTop: 1, scrollLeft: 2, scrollHeight: 3, scrollWidth: 4, deltaX: 5, deltaY: -6 }),
    { scrollTop: 1, scrollLeft: 2, scrollHeight: 3, scrollWidth: 4, deltaX: 5, deltaY: -6 },
  );
  assert.deepEqual(imageEventDetail(40, 30), { width: 40, height: 30 });
});

test("textarea reflects value, placeholder and maxlength, then emits input and confirm", () => {
  const { make } = setup();
  const element = make("wx-textarea", { value: "hello", placeholder: "Write", maxlength: "20", "auto-height": "true" });
  const area = element.__qchatInput;
  assert.equal(area.value, "hello");
  assert.equal(area.placeholder, "Write");
  assert.equal(area.maxLength, 20);
  area.value = "hi";
  area.selectionStart = 1;
  area.dispatchEvent(new ShimEvent("input"));
  const input = element.dispatched.find((entry: ShimEvent) => entry.type === "input");
  assert.deepEqual({ ...input?.detail }, { value: "hi", cursor: 1, keyCode: 0 });
  area.dispatchEvent(new ShimEvent("keydown", { key: "Enter" }));
  const confirm = element.dispatched.find((entry: ShimEvent) => entry.type === "confirm");
  assert.deepEqual({ ...confirm?.detail }, { value: "hi" });
});

test("checkbox reflects checked and emits its state; the group collects checked values", () => {
  const { make } = setup();
  const box = make("wx-checkbox", { value: "a", checked: "true" });
  assert.equal(box.__qchatInput.checked, true);
  box.__qchatInput.checked = false;
  box.__qchatInput.dispatchEvent(new ShimEvent("change"));
  const change = box.dispatched.find((entry: ShimEvent) => entry.type === "change");
  assert.deepEqual({ ...change?.detail }, { value: false });

  const group = make("wx-checkbox-group");
  const first = make("wx-checkbox", { value: "a", checked: "true" });
  const second = make("wx-checkbox", { value: "b" });
  group.appendChild(first);
  group.appendChild(second);
  group.dispatchEvent(new ShimEvent("change"));
  const collected = group.dispatched.filter((entry: ShimEvent) => entry.type === "change").pop();
  assert.deepEqual(plain(collected?.detail), { value: ["a"] });
  assert.deepEqual(plain(group.__qchatValue), ["a"]);
});

test("radio-group keeps one selection and reports its value", () => {
  const { make } = setup();
  const group = make("wx-radio-group");
  const first = make("wx-radio", { value: "a", checked: "true" });
  const second = make("wx-radio", { value: "b", checked: "true" });
  group.appendChild(first);
  group.appendChild(second);
  group.dispatchEvent(new ShimEvent("change"));
  const change = group.dispatched.filter((entry: ShimEvent) => entry.type === "change").pop();
  assert.deepEqual(plain(change?.detail), { value: "a" });
  assert.equal(second.__qchatInput.checked, false);
});

test("switch toggles on tap and ignores a disabled tap", () => {
  const { make } = setup();
  const element = make("wx-switch", { checked: "false" });
  element.__qchatSwitch.dispatchEvent(new ShimEvent("click"));
  const change = element.dispatched.find((entry: ShimEvent) => entry.type === "change");
  assert.deepEqual({ ...change?.detail }, { value: true });
  assert.equal(element.__qchatSwitch.dataset.checked, "true");

  const disabled = make("wx-switch", { checked: "false", disabled: "true" });
  disabled.__qchatSwitch.dispatchEvent(new ShimEvent("click"));
  assert.equal(disabled.dispatched.some((entry: ShimEvent) => entry.type === "change"), false);
});

test("slider reflects min, max and step, then emits changing and change", () => {
  const { make } = setup();
  const element = make("wx-slider", { value: "25", min: "10", max: "50", step: "5", activeColor: "#123456" });
  const input = element.__qchatInput;
  assert.equal(input.min, "10");
  assert.equal(input.max, "50");
  assert.equal(input.step, "5");
  assert.equal(input.value, "25");
  assert.equal(input.style.accentColor, "#123456");
  input.value = "30";
  input.dispatchEvent(new ShimEvent("input"));
  input.dispatchEvent(new ShimEvent("change"));
  const changing = element.dispatched.find((entry: ShimEvent) => entry.type === "changing");
  const change = element.dispatched.find((entry: ShimEvent) => entry.type === "change");
  assert.deepEqual({ ...changing?.detail }, { value: 30 });
  assert.deepEqual({ ...change?.detail }, { value: 30 });
});

test("picker builds selector options and reports the selected index", () => {
  const { make } = setup();
  const element = make("wx-picker", { mode: "selector", range: '["A","B","C"]', value: "1" });
  const select = element.__qchatSelect;
  assert.equal(select.childNodes.length, 3);
  assert.equal(select.value, "1");
  select.value = "2";
  select.dispatchEvent(new ShimEvent("change"));
  const change = element.dispatched.find((entry: ShimEvent) => entry.type === "change");
  assert.deepEqual({ ...change?.detail }, { value: 2 });
});

test("picker date mode uses a native date input", () => {
  const { make } = setup();
  const element = make("wx-picker", { mode: "date", value: "2026-11-28", start: "2020-01-01", end: "2030-12-31" });
  const date = element.__qchatDate;
  assert.equal(date.type, "date");
  assert.equal(date.value, "2026-11-28");
  assert.equal(date.min, "2020-01-01");
  assert.equal(date.max, "2030-12-31");
  date.value = "2026-12-01";
  date.dispatchEvent(new ShimEvent("change"));
  const change = element.dispatched.find((entry: ShimEvent) => entry.type === "change");
  assert.deepEqual({ ...change?.detail }, { value: "2026-12-01" });
});

test("form collects named values on submit and reports reset", () => {
  const { make } = setup();
  const form = make("wx-form");
  form.appendChild(make("wx-input", { name: "title", value: "hello" }));
  form.appendChild(make("wx-switch", { name: "done", checked: "true" }));
  form.dispatchEvent(new ShimEvent("formsubmit"));
  const submit = form.dispatched.find((entry: ShimEvent) => entry.type === "submit");
  assert.deepEqual(plain(submit?.detail), { value: { title: "hello", done: true } });

  form.dispatchEvent(new ShimEvent("formreset"));
  assert.equal(form.dispatched.some((entry: ShimEvent) => entry.type === "reset"), true);
});

test("swiper applies the current index, dots and a change event", () => {
  const { shim } = setup();
  const Swiper = shim.customElements.get("wx-swiper");
  assert.ok(Swiper);
  const swiper: any = new Swiper();
  swiper.setAttribute("current", "1");
  swiper.setAttribute("indicator-dots", "true");
  swiper.appendChild(shim.element("wx-swiper-item"));
  swiper.appendChild(shim.element("wx-swiper-item"));
  swiper.connectedCallback();
  assert.equal(swiper.__qchatSwiper.track.style.transform, "translateX(-100%)");
  assert.equal(swiper.__qchatSwiper.dots.childNodes.length, 2);
  const change = swiper.dispatched.find((entry: ShimEvent) => entry.type === "change");
  assert.deepEqual({ ...change?.detail }, { current: 1, source: "setData" });
});

test("tab bar draws items and reports the selected index", () => {
  const { make } = setup();
  const element = make("wx-tab-bar", { items: '[{"text":"Home"},{"text":"Mine"}]', selected: "0" });
  const buttons = element.__qchatBar.childNodes.filter((node: any) => node.tagName === "button");
  assert.equal(buttons.length, 2);
  assert.equal(buttons[1].childNodes[0].textContent, "Mine");
  buttons[1].dispatchEvent(new ShimEvent("click"));
  assert.equal(element.getAttribute("selected"), "1");
  const change = element.dispatched.filter((entry: ShimEvent) => entry.type === "change").pop();
  assert.deepEqual({ ...change?.detail }, { index: 1 });
});

test("the renderer creates every P1 element", () => {
  const dom = new FakeDomAdapter();
  const view = createViewRenderer(dom);
  const p1 = COMPONENT_REGISTRY.filter((component) => component.priority === "P1");
  const children: RenderNode[] = p1.map((component) => ({
    type: "element",
    tag: `wx-${component.name}`,
    props: {},
    children: [],
  }));
  view.render({ type: "element", tag: "wx-view", props: { class: "page" }, children });
  for (const component of p1) {
    assert.ok(dom.createdTags.includes(`wx-${component.name}`), `${component.name} was not created`);
  }
});

test("video reflects controls, loop, muted, poster and object-fit", () => {
  const { make } = setup();
  const element = make("wx-video", {
    src: "./assets/demo.mp4",
    controls: "false",
    loop: "true",
    muted: "true",
    poster: "./assets/poster.png",
    "object-fit": "cover",
  });
  const video = element.__qchatVideo;
  assert.equal(video.getAttribute("src"), "./assets/demo.mp4");
  assert.equal(video.controls, false);
  assert.equal(video.loop, true);
  assert.equal(video.muted, true);
  assert.equal(video.getAttribute("poster"), "./assets/poster.png");
  assert.equal(video.style.objectFit, "cover");
});

test("video forwards play, pause, ended, timeupdate and fullscreenchange", () => {
  const { make } = setup();
  const element = make("wx-video", { src: "./assets/demo.mp4" });
  const video = element.__qchatVideo;
  video.dispatchEvent(new ShimEvent("play"));
  video.dispatchEvent(new ShimEvent("pause"));
  video.dispatchEvent(new ShimEvent("ended"));
  video.currentTime = 2.5;
  video.duration = 10;
  video.dispatchEvent(new ShimEvent("timeupdate"));
  video.webkitDisplayingFullscreen = true;
  video.dispatchEvent(new ShimEvent("fullscreenchange"));
  const types = element.dispatched.map((entry: ShimEvent) => entry.type);
  for (const type of ["play", "pause", "ended", "timeupdate", "fullscreenchange"]) {
    assert.ok(types.includes(type), `${type} was not forwarded`);
  }
  const time = element.dispatched.find((entry: ShimEvent) => entry.type === "timeupdate");
  assert.deepEqual({ ...time?.detail }, { currentTime: 2.5, duration: 10 });
  const fullscreen = element.dispatched.find((entry: ShimEvent) => entry.type === "fullscreenchange");
  assert.deepEqual({ ...fullscreen?.detail }, { fullScreen: true });
});

test("video refuses a network source instead of drawing a blank player", () => {
  const { make } = setup();
  const element = make("wx-video", { src: "https://cdn.test/demo.mp4" });
  assert.equal(element.__qchatVideo.getAttribute("src"), null);
  const errors = element.dispatched.filter((entry: ShimEvent) => entry.type === "error");
  assert.equal(errors.length, 1);
  assert.match(String(errors[0].detail.errMsg), /package asset/);
  // Re-applying the same refused source must not spam another error.
  element.connectedCallback();
  assert.equal(element.dispatched.filter((entry: ShimEvent) => entry.type === "error").length, 1);
});

test("video plays a package source and drops a remote poster", () => {
  const { make } = setup();
  const element = make("wx-video", { src: "./assets/demo.mp4", poster: "https://cdn.test/p.png" });
  assert.equal(element.__qchatVideo.getAttribute("src"), "./assets/demo.mp4");
  assert.equal(element.__qchatVideo.getAttribute("poster"), null);
  assert.equal(element.dispatched.some((entry: ShimEvent) => entry.type === "error"), false);
});

test("canvas draws actions and exports a data URL", async () => {
  const { make } = setup();
  const element = make("wx-canvas", { "canvas-id": "cv2d" });
  const result = await element.__qchatCommand("draw", {
    actions: [
      { op: "set", key: "fillStyle", value: "#ff0000" },
      { op: "call", method: "fillRect", args: [0, 0, 10, 10] },
      { op: "call", method: "beginPath", args: [] },
      { op: "call", method: "arc", args: [5, 5, 4, 0, 6.283] },
      { op: "call", method: "fill", args: [] },
    ],
  });
  assert.equal(result.applied, 5);
  const context = element.__qchatCanvas.getContext("2d");
  assert.ok(context.operations.some((entry: any) => entry.name === "fillRect"));
  assert.ok(context.operations.some((entry: any) => entry.name === "arc"));
  const exported = await element.__qchatCommand("export", { fileType: "jpg", quality: 0.8 });
  assert.match(String(exported.dataUrl), /^data:image\/jpeg;base64,/);
});

test("canvas maps arcTo, transform, setTransform and a pattern fill", async () => {
  const { make } = setup();
  const element = make("wx-canvas", { "canvas-id": "cvlegacy" });
  const result = await element.__qchatCommand("draw", {
    actions: [
      { op: "call", method: "beginPath", args: [] },
      { op: "call", method: "arcTo", args: [10, 5, 20, 15, 4] },
      { op: "call", method: "transform", args: [2, 0, 0, 2, 1, 1] },
      { op: "call", method: "setTransform", args: [1, 0, 0, 1, 0, 0] },
      { op: "pattern", id: "p1", image: "./assets/tex.png", repetition: "repeat-x" },
      { op: "setPattern", key: "fillStyle", id: "p1" },
      { op: "call", method: "fillRect", args: [0, 0, 8, 8] },
    ],
  });
  assert.equal(result.applied, 7);
  const context = element.__qchatCanvas.getContext("2d");
  const names = context.operations.map((entry: any) => entry.name);
  assert.deepEqual(names, ["beginPath", "arcTo", "transform", "setTransform", "createPattern", "fillRect"]);
  const arcTo = context.operations.find((entry: any) => entry.name === "arcTo");
  assert.deepEqual(arcTo.args, [10, 5, 20, 15, 4]);
  const transform = context.operations.find((entry: any) => entry.name === "transform");
  assert.deepEqual(transform.args, [2, 0, 0, 2, 1, 1]);
  const setTransform = context.operations.find((entry: any) => entry.name === "setTransform");
  assert.deepEqual(setTransform.args, [1, 0, 0, 1, 0, 0]);
  const pattern = context.operations.find((entry: any) => entry.name === "createPattern");
  assert.equal(pattern.args[1], "repeat-x");
  assert.equal(pattern.args[0].src, "./assets/tex.png");
  // setPattern stores the pattern object itself as the fill style.
  assert.equal(context.fillStyle, element.__qchatPatterns.p1);
});

test("canvas replays Path2D actions into the WebView Path2D", async () => {
  const { make } = setup();
  const element = make("wx-canvas", { "canvas-id": "cvpath" });
  const ops = [
    { op: "moveTo", args: [1, 2] },
    { op: "lineTo", args: [30, 40] },
    { op: "closePath", args: [] },
  ];
  const result = await element.__qchatCommand("draw", {
    actions: [
      { op: "fillPath", ops, args: ["evenodd"] },
      { op: "strokePath", ops, args: [] },
      { op: "clipPath", ops, args: [] },
    ],
  });
  assert.equal(result.applied, 3);
  const context = element.__qchatCanvas.getContext("2d");
  assert.deepEqual(
    context.operations.map((entry: any) => entry.name),
    ["fill", "stroke", "clip"],
  );
  const fill = context.operations.find((entry: any) => entry.name === "fill");
  assert.deepEqual(plain(fill.args[0].ops), ops);
  assert.deepEqual(fill.args.slice(1), ["evenodd"]);
  const stroke = context.operations.find((entry: any) => entry.name === "stroke");
  assert.deepEqual(plain(stroke.args[0].ops), ops);
  const clip = context.operations.find((entry: any) => entry.name === "clip");
  assert.deepEqual(plain(clip.args[0].ops), ops);
});

test("canvas rejects a path action when the WebView has no Path2D", async () => {
  const { make, shim } = setup();
  const element = make("wx-canvas", { "canvas-id": "cvnopath" });
  const saved = (shim.window as any).Path2D;
  delete (shim.window as any).Path2D;
  try {
    await assert.rejects(
      element.__qchatCommand("draw", { actions: [{ op: "fillPath", ops: [] }] }),
      (error: any) => error.code === "CANVAS_UNSUPPORTED_METHOD",
    );
  } finally {
    (shim.window as any).Path2D = saved;
  }
});

test("canvas reads and writes pixel data for the legacy image-data API", async () => {
  const { make } = setup();
  const element = make("wx-canvas", { "canvas-id": "cvpixels" });
  const read = await element.__qchatCommand("read", { x: 1, y: 2, width: 2, height: 1 });
  assert.deepEqual({ width: read.width, height: read.height }, { width: 2, height: 1 });
  const expected = Buffer.from(Array.from({ length: 8 }, (_, index) => (index * 7) & 255));
  assert.equal(Buffer.from(String(read.data), "base64").toString("hex"), expected.toString("hex"));

  const written = Buffer.from([9, 8, 7, 6, 5, 4, 3, 2]);
  const write = await element.__qchatCommand("write", {
    x: 3, y: 4, width: 2, height: 1,
    data: written.toString("base64"),
  });
  assert.deepEqual(plain(write), { width: 2, height: 1 });
  const context = element.__qchatCanvas.getContext("2d");
  const put = context.operations.find((entry: any) => entry.name === "putImageData");
  assert.equal(put.args[1], 3);
  assert.equal(put.args[2], 4);
  assert.deepEqual(Array.from(put.args[0].data), [9, 8, 7, 6, 5, 4, 3, 2]);
  assert.equal(put.args[0].width, 2);
  assert.equal(put.args[0].height, 1);

  await assert.rejects(
    element.__qchatCommand("write", { x: 0, y: 0, width: 2, height: 1, data: "AAAA" }),
    (error: any) => error.code === "CANVAS_INVALID_DATA",
  );
});

test("canvas loads an image source for Canvas.createImage", async () => {
  const { make } = setup();
  const element = make("wx-canvas", { "canvas-id": "cvimage" });
  const loaded = await element.__qchatCommand("image", { src: "./assets/logo.png" });
  assert.equal(loaded.src, "./assets/logo.png");
  assert.equal(loaded.width, 1);
  assert.equal(loaded.height, 1);
  await assert.rejects(
    element.__qchatCommand("image", { src: "" }),
    (error: any) => error.code === "CANVAS_INVALID_SOURCE",
  );
});

test("canvas applies putImageData from Canvas.createImageData", async () => {
  const { make } = setup();
  const element = make("wx-canvas", { "canvas-id": "cvput" });
  const written = Buffer.from([9, 8, 7, 6, 5, 4, 3, 2]);
  const result = await element.__qchatCommand("draw", {
    actions: [{
      op: "putImageData",
      image: { width: 2, height: 1, data: written.toString("base64") },
      args: [3, 4, 0, 0, 2, 1],
    }],
  });
  assert.equal(result.applied, 1);
  const context = element.__qchatCanvas.getContext("2d");
  const put = context.operations.find((entry: any) => entry.name === "putImageData");
  assert.equal(put.args[1], 3);
  assert.equal(put.args[2], 4);
  assert.deepEqual(Array.from(put.args[0].data), [9, 8, 7, 6, 5, 4, 3, 2]);
  assert.equal(put.args[0].width, 2);
  assert.equal(put.args[0].height, 1);
  // The dirty rectangle stays after dx and dy.
  assert.deepEqual(put.args.slice(3), [0, 0, 2, 1]);

  await assert.rejects(
    element.__qchatCommand("draw", {
      actions: [{ op: "putImageData", image: { width: 2, height: 1, data: "AAAA" }, args: [0, 0] }],
    }),
    (error: any) => error.code === "CANVAS_INVALID_DATA",
  );
});

test("offscreen canvas draws outside the page tree", async () => {
  const { shim } = setup();
  const factory = (shim.window as any).__qchatOffscreenCanvas;
  assert.equal(typeof factory, "function");
  const element = factory("__qchatOffscreen1", 2, 1);
  assert.equal(element.__qchatCanvas.width, 2);
  assert.equal(element.__qchatCanvas.height, 1);

  const result = await element.__qchatCommand("draw", {
    actions: [
      { op: "set", key: "fillStyle", value: "#123456" },
      { op: "call", method: "fillRect", args: [0, 0, 2, 1] },
    ],
  });
  assert.equal(result.applied, 2);
  const context = element.__qchatCanvas.getContext("2d");
  const fill = context.operations.find((entry: any) => entry.name === "fillRect");
  assert.deepEqual(fill.args, [0, 0, 2, 1]);

  const resized = await element.__qchatCommand("resize", { width: 4, height: 3 });
  assert.deepEqual(plain(resized), { width: 4, height: 3 });
  assert.equal(element.__qchatCanvas.width, 4);
  assert.equal(element.__qchatCanvas.height, 3);

  await assert.rejects(
    element.__qchatCommand("resize", { width: -1, height: 1 }),
    (error: any) => error.code === "CANVAS_INVALID_SIZE",
  );
  await assert.rejects(
    element.__qchatCommand("bogus", {}),
    (error: any) => error.code === "CANVAS_UNKNOWN_COMMAND",
  );
});

test("canvas draws an image from a package path after the loader fix", async () => {
  const { make } = setup();
  const element = make("wx-canvas", {});
  const result = await element.__qchatCommand("draw", {
    actions: [{ op: "call", method: "drawImage", args: ["./assets/tex.png", 0, 0, 10, 10] }],
  });
  assert.equal(result.applied, 1);
  const context = element.__qchatCanvas.getContext("2d");
  const draw = context.operations.find((entry: any) => entry.name === "drawImage");
  assert.equal(draw.args[0].src, "./assets/tex.png");
  assert.deepEqual(draw.args.slice(1), [0, 0, 10, 10]);
});

test("canvas rejects an unknown action and an unsupported type", async () => {
  const { make } = setup();
  const element = make("wx-canvas", { type: "webgl" });
  assert.equal(element.dispatched.some((entry: ShimEvent) => entry.type === "error"), true);
  await assert.rejects(
    element.__qchatCommand("draw", { actions: [{ op: "bogus" }] }),
    (error: any) => error.code === "CANVAS_INVALID_ACTION",
  );
});

test("canvas resizes explicitly and reports its node size", async () => {
  const { make } = setup();
  const element = make("wx-canvas", {});
  const resized = await element.__qchatCommand("resize", { width: 200, height: 100 });
  assert.deepEqual({ width: resized.width, height: resized.height }, { width: 200, height: 100 });
  const described = element.__qchatDescribe();
  assert.equal(described.width, 200);
  assert.equal(described.height, 100);
});

test("camera starts, emits initdone and captures a frame", async () => {
  const { make } = setup();
  const element = make("wx-camera", { "device-position": "front" });
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
  assert.equal(element.dispatched.some((entry: ShimEvent) => entry.type === "initdone"), true);
  element.__qchatVideo.videoWidth = 640;
  element.__qchatVideo.videoHeight = 480;
  const photo = await element.__qchatCommand("takePhoto", { quality: "high" });
  assert.match(String(photo.tempImagePath), /^data:image\/jpeg;base64,/);
  assert.equal(photo.width, 640);
  assert.equal(photo.height, 480);
  await element.__qchatCommand("stop", {});
  assert.equal(element.dispatched.some((entry: ShimEvent) => entry.type === "stop"), true);
});

test("camera reports a refused permission instead of pretending to capture", async () => {
  const { make, shim } = setup();
  shim.setCameraError("Permission denied");
  const element = make("wx-camera", {});
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
  const error = element.dispatched.find((entry: ShimEvent) => entry.type === "error");
  assert.ok(error);
  assert.match(String(detailOf(error).errMsg), /Permission denied/);
  await assert.rejects(
    element.__qchatCommand("takePhoto", {}),
    (cause: any) => cause.code === "CAMERA_NOT_READY",
  );
});

test("camera reports mode=scanCode as unsupported", async () => {
  const { make } = setup();
  const element = make("wx-camera", { mode: "scanCode" });
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
  const error = element.dispatched.find((entry: ShimEvent) => entry.type === "error");
  assert.ok(error);
  assert.equal(detailOf(error).code, "CAMERA_SCAN_UNSUPPORTED");
});

test("map draws, reports center and scale, and forwards a marker tap", async () => {
  const { make } = setup();
  const element = make("wx-map", {
    longitude: "116.397428",
    latitude: "39.90923",
    scale: "16",
    markers: JSON.stringify([{ id: 7, latitude: 39.91, longitude: 116.4, title: "A" }]),
  });
  element.__qchatDraw();
  assert.equal(element.dispatched.some((entry: ShimEvent) => entry.type === "updated"), true);
  const center = await element.__qchatCommand("getCenterLocation", {});
  assert.equal(Math.round(center.latitude * 1000) / 1000, 39.909);
  const scale = await element.__qchatCommand("getScale", {});
  assert.equal(scale.scale, 16);
  const marker = element.__qchatMarkerLayer.querySelector("button");
  assert.ok(marker);
  marker.dispatchEvent(new ShimEvent("click"));
  const tap = element.dispatched.find((entry: ShimEvent) => entry.type === "markertap");
  assert.ok(tap);
  assert.equal(detailOf(tap).markerId, 7);
});

test("map includePoints centres the region on its points", async () => {
  const { make } = setup();
  const element = make("wx-map", {});
  await element.__qchatCommand("includePoints", {
    points: [
      { latitude: 39.9, longitude: 116.3 },
      { latitude: 40.0, longitude: 116.5 },
    ],
  });
  const center = await element.__qchatCommand("getCenterLocation", {});
  assert.equal(Math.round(center.latitude * 1000) / 1000, 39.95);
  assert.equal(Math.round(center.longitude * 1000) / 1000, 116.4);
});

test("the renderer creates the supported P2 element", () => {
  const dom = new FakeDomAdapter();
  const view = createViewRenderer(dom);
  view.render({
    type: "element",
    tag: "wx-view",
    props: {},
    children: [{ type: "element", tag: "wx-video", props: { src: "./assets/demo.mp4" }, children: [] }],
  });
  assert.ok(dom.createdTags.includes("wx-video"));
  assert.equal(dom.createdTags.includes("wx-canvas"), false);
});

test("every registered web component observes exactly the registry properties", () => {
  // `WEB_COMPONENTS` is generated from the registry, so this compares the
  // generated list with what each custom element really declares. A property
  // added to the registry but not to the element would never reach `update`.
  const { shim } = setup();
  for (const definition of WEB_COMPONENTS) {
    const ctor = shim.customElements.get(definition.tag) as unknown as { observedAttributes: string[] } | undefined;
    assert.ok(ctor, `${definition.tag} is not registered`);
    assert.deepEqual(
      [...ctor.observedAttributes].sort(),
      [...definition.observedAttributes].sort(),
      `${definition.name} observes different attributes than the registry declares`,
    );
  }
});

test("every registry component has an explicit implementation status", () => {
  for (const definition of COMPONENT_REGISTRY) {
    const implementation = componentImplementation(definition.name);
    assert.ok(implementation, `${definition.name} has no implementation status`);
    assert.ok(IMPLEMENTATION_STATUSES.includes(implementation.status), `${definition.name} has an unknown status`);
    if (definition.status === "Unsupported") {
      assert.equal(implementation.status, "unsupported", `${definition.name} is refused at build time`);
    }
    if (implementation.status === "supported" || implementation.status === "partial") {
      assert.ok(webComponentByName(definition.name), `${definition.name} claims a runtime but has no web component`);
    }
  }
  // The seven components this task added must be a real claim, not `recognized`.
  for (const name of ["scroll-view", "swiper", "swiper-item", "movable-area", "movable-view", "cover-view", "cover-image", "match-media", "page-container"]) {
    assert.equal(componentImplementation(name)?.status, "supported", `${name} is not supported`);
  }
});

test("scroll-view leaves the scrollbar to the app", () => {
  const { make } = setup();
  // WeChat's default is a visible scrollbar; the runtime must not force it off.
  const automatic = make("wx-scroll-view", { "scroll-y": "true" });
  assert.equal(automatic.__qchatScroller.dataset.scrollbar, "true");
  const hidden = make("wx-scroll-view", { "scroll-y": "true", "show-scrollbar": "false" });
  assert.equal(hidden.__qchatScroller.dataset.scrollbar, "false");
  hidden.setAttribute("show-scrollbar", "true");
  assert.equal(hidden.__qchatScroller.dataset.scrollbar, "true");
});

test("scroll-view maps layout and physics attributes onto the scroller", () => {
  const { make } = setup();
  const element = make("wx-scroll-view", {
    "scroll-x": "true",
    "scroll-y": "true",
    "enable-flex": "true",
    "bounces": "false",
    "scroll-anchoring": "true",
    "fast-deceleration": "true",
    "enable-back-to-top": "true",
  });
  const scroller = element.__qchatScroller;
  assert.equal(scroller.dataset.flex, "true");
  assert.equal(scroller.dataset.bounces, "false");
  assert.equal(scroller.dataset.anchoring, "true");
  assert.equal(scroller.dataset.fastDeceleration, "true");
  assert.equal(scroller.dataset.backToTop, "true");
  assert.equal(typeof element.scrollToTop, "function");
  // A later update must follow the attribute.
  element.setAttribute("bounces", "true");
  assert.equal(scroller.dataset.bounces, "true");
  element.setAttribute("enable-flex", "false");
  assert.equal(scroller.dataset.flex, "false");
});

test("scroll-view scroll-into-view scrolls to a light-DOM child by id", () => {
  const { shim } = setup();
  const ScrollView = shim.customElements.get("wx-scroll-view") as any;
  const element: any = new ScrollView();
  element.setAttribute("scroll-y", "true");
  element.setAttribute("scroll-into-view", "it0");
  const first = shim.element("wx-view", { id: "it0" });
  first.offsetTop = 120;
  const second = shim.element("wx-view", { id: "it1" });
  second.offsetTop = 40;
  element.appendChild(first);
  element.appendChild(second);
  element.connectedCallback();
  assert.equal(element.__qchatScroller.scrollTop, 120);
  // The same id twice must not fight a user who scrolled away.
  element.__qchatScroller.scrollTop = 0;
  element.setAttribute("scroll-into-view", "it0");
  assert.equal(element.__qchatScroller.scrollTop, 0);
  element.setAttribute("scroll-into-view", "it1");
  assert.equal(element.__qchatScroller.scrollTop, 40);
});

test("scroll-view refresher follows the pull and reports refresh", () => {
  const { make } = setup();
  const element = make("wx-scroll-view", {
    "scroll-y": "true",
    "refresher-enabled": "true",
    "refresher-threshold": "50",
    "refresher-background": "#f9fafb",
  });
  const scroller = element.__qchatScroller;
  const refresher = element.__qchatRefresher;
  assert.equal(refresher.style.background, "#f9fafb");
  scroller.dispatchEvent(new ShimEvent("touchstart", { touches: [{ clientX: 0, clientY: 0 }] }));
  scroller.dispatchEvent(new ShimEvent("touchmove", { touches: [{ clientX: 0, clientY: 80 }] }));
  const pulling = element.dispatched.find((entry: ShimEvent) => entry.type === "refresherpulling");
  assert.ok(pulling, "no refresherpulling event");
  assert.equal(refresher.style.height, "62px"); // 50 + (80 - 50) * 0.4
  scroller.dispatchEvent(new ShimEvent("touchend", { changedTouches: [{ clientX: 0, clientY: 80 }] }));
  assert.ok(element.dispatched.some((entry: ShimEvent) => entry.type === "refresherrefresh"));
  assert.equal(refresher.style.height, "50px");
});

test("scroll-view refresher-triggered is controlled by the page", () => {
  const { make } = setup();
  const element = make("wx-scroll-view", {
    "scroll-y": "true",
    "refresher-enabled": "true",
    "refresher-threshold": "40",
  });
  element.setAttribute("refresher-triggered", "true");
  assert.equal(element.__qchatRefresher.style.height, "40px");
  element.setAttribute("refresher-triggered", "false");
  assert.equal(element.__qchatRefresher.style.height, "0px");
  assert.ok(element.dispatched.some((entry: ShimEvent) => entry.type === "refresherrestore"));
});

test("swiper honours margins, multiple items and the easing function", () => {
  const { shim } = setup();
  const Swiper = shim.customElements.get("wx-swiper") as any;
  const swiper: any = new Swiper();
  swiper.setAttribute("previous-margin", "20px");
  swiper.setAttribute("next-margin", "30px");
  swiper.setAttribute("display-multiple-items", "2");
  swiper.setAttribute("easing-function", "easeInCubic");
  swiper.setAttribute("indicator-dots", "true");
  swiper.setAttribute("indicator-active-color", "#ffffff");
  for (let index = 0; index < 4; index += 1) swiper.appendChild(shim.element("wx-swiper-item"));
  swiper.connectedCallback();
  const state = swiper.__qchatSwiper;
  assert.equal(swiper.style["--qchat-swiper-prev"], "20px");
  assert.equal(swiper.style["--qchat-swiper-next"], "30px");
  assert.equal(swiper.style["--qchat-swiper-count"], "2");
  // 4 items with 2 visible leaves 3 pages.
  assert.equal(state.dots.childNodes.length, 3);
  assert.equal(state.dots.childNodes[0].style.background, "#ffffff");
  // One page step is half the track.
  swiper.setAttribute("current", "1");
  assert.equal(state.track.style.transform, "translateX(-50%)");
  assert.match(state.track.style.transition, /cubic-bezier\(0\.55,0\.06,0\.68,0\.19\)/);
});

test("swiper drags between slides and reports transition and animationfinish", () => {
  const { shim } = setup();
  const Swiper = shim.customElements.get("wx-swiper") as any;
  const swiper: any = new Swiper();
  for (let index = 0; index < 3; index += 1) swiper.appendChild(shim.element("wx-swiper-item"));
  swiper.clientWidth = 300;
  swiper.connectedCallback();
  const state = swiper.__qchatSwiper;
  swiper.dispatchEvent(new ShimEvent("touchstart", { touches: [{ clientX: 200, clientY: 0 }] }));
  swiper.dispatchEvent(new ShimEvent("touchmove", { touches: [{ clientX: 100, clientY: 0 }] }));
  assert.equal(state.track.style.transition, "none");
  assert.equal(state.track.style.transform, "translateX(calc(0% + -100px))");
  swiper.dispatchEvent(new ShimEvent("touchend", { changedTouches: [{ clientX: 100, clientY: 0 }] }));
  assert.equal(state.index, 1);
  assert.ok(swiper.dispatched.some((entry: ShimEvent) => entry.type === "change" && detailOf(entry).current === 1));
  assert.ok(swiper.dispatched.some((entry: ShimEvent) => entry.type === "transition"));
  state.track.dispatchEvent(new ShimEvent("transitionend"));
  assert.ok(swiper.dispatched.some((entry: ShimEvent) => entry.type === "animationfinish" && detailOf(entry).current === 1));
});

test("swiper skips hidden items and wraps around when circular", () => {
  const { shim } = setup();
  const Swiper = shim.customElements.get("wx-swiper") as any;

  const skipping: any = new Swiper();
  skipping.setAttribute("skip-hidden-unit-nodes", "true");
  skipping.appendChild(shim.element("wx-swiper-item"));
  skipping.appendChild(shim.element("wx-swiper-item", { hidden: "" }));
  skipping.appendChild(shim.element("wx-swiper-item"));
  skipping.connectedCallback();
  // Two visible items mean two pages, so index 2 clamps to the last page.
  skipping.setAttribute("current", "2");
  assert.equal(skipping.__qchatSwiper.index, 1);

  const circular: any = new Swiper();
  circular.setAttribute("circular", "true");
  for (let index = 0; index < 3; index += 1) circular.appendChild(shim.element("wx-swiper-item"));
  circular.connectedCallback();
  circular.setAttribute("current", "3");
  assert.equal(circular.__qchatSwiper.index, 0);
  circular.setAttribute("current", "-1");
  assert.equal(circular.__qchatSwiper.index, 2);
});

test("swiper-item keeps its item-id", () => {
  const { make } = setup();
  const item = make("wx-swiper-item", { "item-id": "slide-a" });
  assert.equal(item.dataset.itemId, "slide-a");
  item.setAttribute("item-id", "slide-b");
  assert.equal(item.dataset.itemId, "slide-b");
});

function movable(tag: string, attrs: Record<string, string> = {}): any {
  const { shim } = setup();
  const Area = shim.customElements.get("wx-movable-area") as any;
  const View = shim.customElements.get("wx-movable-view") as any;
  const area: any = new Area();
  area.clientWidth = 200;
  area.clientHeight = 200;
  const view: any = new View();
  view.offsetWidth = 50;
  view.offsetHeight = 50;
  for (const [name, value] of Object.entries(attrs)) view.setAttribute(name, value);
  area.appendChild(view);
  area.connectedCallback();
  view.connectedCallback();
  return { shim, area, view };
}

test("movable-view drags inside its area and reports the position", () => {
  const { view } = movable("wx-movable-view", { direction: "all" });
  view.dispatchEvent(new ShimEvent("touchstart", { touches: [{ clientX: 0, clientY: 0 }] }));
  view.dispatchEvent(new ShimEvent("touchmove", { touches: [{ clientX: 40, clientY: 30 }] }));
  assert.equal(view.style.transform, "translate3d(40px, 30px, 0) scale(1)");
  const change = view.dispatched.filter((entry: ShimEvent) => entry.type === "change").pop();
  assert.deepEqual({ x: change?.detail.x, y: change?.detail.y, source: change?.detail.source }, { x: 40, y: 30, source: "touch" });
});

test("movable-view honours direction, disabled and out-of-bounds", () => {
  const vertical = movable("wx-movable-view", { direction: "vertical" });
  vertical.view.dispatchEvent(new ShimEvent("touchstart", { touches: [{ clientX: 0, clientY: 0 }] }));
  vertical.view.dispatchEvent(new ShimEvent("touchmove", { touches: [{ clientX: 60, clientY: 20 }] }));
  assert.equal(vertical.view.style.transform, "translate3d(0px, 20px, 0) scale(1)");

  const disabled = movable("wx-movable-view", { direction: "all", disabled: "" });
  disabled.view.dispatchEvent(new ShimEvent("touchstart", { touches: [{ clientX: 0, clientY: 0 }] }));
  disabled.view.dispatchEvent(new ShimEvent("touchmove", { touches: [{ clientX: 40, clientY: 40 }] }));
  assert.equal(disabled.view.style.transform, "translate3d(0px, 0px, 0) scale(1)");

  // maxX/maxY are 150; 250 is 100 past the edge, damped by 20/(20+20).
  const bounce = movable("wx-movable-view", { direction: "all", "out-of-bounds": "", damping: "20" });
  bounce.view.dispatchEvent(new ShimEvent("touchstart", { touches: [{ clientX: 0, clientY: 0 }] }));
  bounce.view.dispatchEvent(new ShimEvent("touchmove", { touches: [{ clientX: 250, clientY: 0 }] }));
  assert.equal(bounce.view.style.transform, "translate3d(200px, 0px, 0) scale(1)");
  const outOfBounds = bounce.view.dispatched.filter((entry: ShimEvent) => entry.type === "change").pop();
  assert.equal(outOfBounds?.detail.source, "touch-out-of-bounds");
});

test("movable-view follows x, y and scale-value from the page", () => {
  const { view } = movable("wx-movable-view", { direction: "all", scale: "", "scale-min": "0.5", "scale-max": "2" });
  view.setAttribute("x", "30");
  view.setAttribute("y", "40");
  assert.equal(view.style.transform, "translate3d(30px, 40px, 0) scale(1)");
  view.setAttribute("scale-value", "3");
  assert.match(view.style.transform, /scale\(2\)$/); // clamped to scale-max
});

test("cover-view and cover-image are ordinary DOM", () => {
  const { make } = setup();
  const view = make("wx-cover-view", { "scroll-top": "24" });
  assert.equal(view.scrollTop, 24);
  const image = make("wx-cover-image", { src: "./images/test.png" });
  const img = image.__qchatCoverImage;
  assert.equal(img.getAttribute("src"), "./images/test.png");
  img.naturalWidth = 40;
  img.naturalHeight = 20;
  img.dispatchEvent(new ShimEvent("load"));
  assert.deepEqual({ ...image.dispatched[0].detail }, { width: 40, height: 20 });
  img.dispatchEvent(new ShimEvent("error"));
  assert.equal(image.dispatched[1].type, "error");
  image.setAttribute("src", "./images/other.png");
  assert.equal(img.getAttribute("src"), "./images/other.png");
});

test("match-media evaluates its query and reacts to a resize", () => {
  const { shim, make } = setup();
  const element = make("wx-match-media", { "min-width": "600px", orientation: "landscape" });
  assert.equal(element.dataset.matched, "false");
  assert.equal(element.style.display, "none");
  const list = shim.mediaQueries()[shim.mediaQueries().length - 1];
  assert.equal(list.listenerCount, 1);
  shim.setViewport(800, 600);
  assert.equal(element.dataset.matched, "true");
  assert.equal(element.style.display, "contents");
  element.disconnectedCallback();
  assert.equal(list.listenerCount, 0);
});

test("page-container animates in, locks the page and reports its lifecycle", () => {
  const { shim, make } = setup();
  const element = make("wx-page-container", { show: "true", position: "bottom", duration: "0", round: "" });
  assert.deepEqual(element.dispatched.map((entry: ShimEvent) => entry.type), ["beforeenter", "enter", "afterenter"]);
  assert.equal(element.dataset.open, "true");
  assert.equal(element.dataset.position, "bottom");
  assert.equal(shim.document.documentElement.style.overflow, "hidden");
  element.shadowRoot.querySelector(".backdrop").dispatchEvent(new ShimEvent("click"));
  assert.ok(element.dispatched.some((entry: ShimEvent) => entry.type === "clickoverlay"));
  element.setAttribute("show", "false");
  const types = element.dispatched.map((entry: ShimEvent) => entry.type);
  assert.deepEqual(types.slice(-3), ["beforeleave", "leave", "afterleave"]);
  assert.equal(element.style.display, "none");
  assert.equal(shim.document.documentElement.style.overflow, "");
});

test("nested page-containers lock the page once and release it once", () => {
  const { shim, make } = setup();
  const first = make("wx-page-container", { show: "true", duration: "0" });
  const second = make("wx-page-container", { show: "true", duration: "0" });
  assert.equal(shim.document.documentElement.style.overflow, "hidden");
  first.setAttribute("show", "false");
  assert.equal(shim.document.documentElement.style.overflow, "hidden");
  second.setAttribute("show", "false");
  assert.equal(shim.document.documentElement.style.overflow, "");
});

test("text exposes user-select alongside selectable", () => {
  const { make } = setup();
  const element = make("wx-text", { "user-select": "true" });
  assert.match(element.__qchatStyle.textContent, /\[user-select="true"\]\)\{user-select:text/);
  assert.deepEqual([...element.constructor.observedAttributes], ["selectable", "user-select", "space", "decode"]);
});

test("rich-text renders the nodes array with whitelisted tags and attributes", () => {
  const { make } = setup();
  const nodes = [
    {
      name: "div",
      attrs: { style: "color:#dc2626;font-weight:700;", onclick: "steal()" },
      children: [{ type: "text", text: "a b" }],
    },
  ];
  const element = make("wx-rich-text", { nodes: JSON.stringify(nodes), space: "nbsp" });
  const div = element.childNodes.find((node: any) => node.tagName === "div");
  assert.ok(div, "the div was not rendered");
  assert.equal(div.getAttribute("style"), "color:#dc2626;font-weight:700;");
  assert.equal(div.getAttribute("onclick"), null);
  assert.equal(div.childNodes[0].nodeValue, "a\u00a0b");
});

test("rich-text strips scripts, event handlers and javascript: URLs from an HTML string", () => {
  const { make } = setup();
  const html = [
    "<script>alert(1)</script>",
    "<style>body{display:none}</style>",
    "<b onclick=\"steal()\">bold</b>",
    "<a href=\"javascript:alert(1)\">link</a>",
    "<img src=\"x\" onerror=\"steal()\">",
    "<foo>unwrapped</foo>",
  ].join("");
  const element = make("wx-rich-text", { nodes: html });
  const tags = element.childNodes.filter((node: any) => node.nodeValue === null).map((node: any) => node.tagName);
  assert.deepEqual(tags, ["b", "a", "img"]);
  const bold = element.childNodes.find((node: any) => node.tagName === "b");
  assert.equal(bold.getAttribute("onclick"), null);
  assert.equal(bold.textContent, "bold");
  const link = element.childNodes.find((node: any) => node.tagName === "a");
  assert.equal(link.getAttribute("href"), null);
  const image = element.childNodes.find((node: any) => node.tagName === "img");
  assert.equal(image.getAttribute("onerror"), null);
  const texts = element.childNodes.filter((node: any) => node.nodeValue !== null).map((node: any) => node.nodeValue);
  assert.equal(texts.includes("unwrapped"), true);
  assert.equal(texts.join("").includes("alert(1)"), false);
});

test("rich-text re-renders when nodes changes and leaves authored children alone", () => {
  const { make } = setup();
  const element = make("wx-rich-text", { nodes: "<b>one</b>" });
  assert.equal(element.querySelector("b")?.textContent, "one");
  element.setAttribute("nodes", "<i>two</i>");
  assert.equal(element.querySelector("i")?.textContent, "two");
  assert.equal(element.querySelector("b"), null);
  const authored = make("wx-rich-text", {});
  authored.appendChild(make("wx-text"));
  assert.equal(authored.childNodes.length, 1);
});

test("progress maps percent, colours and the active stripes, then emits activeend", () => {
  const { shim, make } = setup();
  const element = make("wx-progress", {
    percent: "30",
    "show-info": "true",
    "stroke-width": "10",
    "border-radius": "6",
    "font-size": "14",
    activeColor: "#2563eb",
    backgroundColor: "#e5e7eb",
    active: "",
    "active-mode": "backwards",
    duration: "30",
  });
  assert.equal(element.__qchatBar.style.width, "30%");
  assert.equal(element.__qchatBar.style.backgroundColor, "#2563eb");
  assert.equal(element.__qchatTrack.style.height, "10px");
  assert.equal(element.__qchatTrack.style.backgroundColor, "#e5e7eb");
  assert.equal(element.__qchatBar.style.borderRadius, "6px");
  assert.equal(element.__qchatBar.dataset.active, "true");
  assert.equal(element.__qchatBar.dataset.mode, "backwards");
  assert.equal(element.__qchatInfo.style.display, "block");
  assert.equal(element.__qchatInfo.style.fontSize, "14px");
  assert.equal(element.__qchatInfo.textContent, "30%");
  assert.equal(element.dispatched.some((entry: ShimEvent) => entry.type === "activeend"), false);
  shim.runTimers();
  assert.equal(element.dispatched.some((entry: ShimEvent) => entry.type === "activeend"), true);
  element.setAttribute("percent", "50");
  assert.equal(element.__qchatBar.style.width, "50%");
  assert.equal(element.__qchatInfo.textContent, "50%");
});

test("progress clamps percent and hides the info by default", () => {
  const { make } = setup();
  const over = make("wx-progress", { percent: "140" });
  assert.equal(over.__qchatBar.style.width, "100%");
  assert.equal(over.__qchatInfo.style.display, "none");
  const under = make("wx-progress", { percent: "-20" });
  assert.equal(under.__qchatBar.style.width, "0%");
});

test("icon draws the nine WeChat types as inline SVG", () => {
  const { make } = setup();
  for (const type of ["success", "success_no_circle", "info", "warn", "waiting", "cancel", "download", "search", "clear"]) {
    const element = make("wx-icon", { type });
    assert.notEqual(element.__qchatIcon.innerHTML, "", `${type} drew nothing`);
  }
  const sized = make("wx-icon", { type: "success", size: "28", color: "#2563eb" });
  assert.equal(sized.__qchatIcon.style.width, "28px");
  assert.equal(sized.__qchatIcon.style.height, "28px");
  assert.equal(sized.__qchatIcon.style.color, "#2563eb");
  const unknown = make("wx-icon", { type: "not-a-type" });
  assert.equal(unknown.__qchatIcon.innerHTML, "");
});

test("open-data shows the declared fallbacks instead of pretending to know the user", () => {
  const { make } = setup();
  const named = make("wx-open-data", { type: "userNickName", lang: "en", "default-text": "(default-text)" });
  assert.equal(named.__qchatOpenText.textContent, "(default-text)");
  assert.equal(named.__qchatOpenText.style.display, "inline");
  assert.equal(named.__qchatOpenAvatar.style.display, "none");

  const vietnamese = make("wx-open-data", { type: "userNickName", lang: "zh_CN" });
  assert.equal(vietnamese.__qchatOpenText.textContent, "\u5fae\u4fe1\u7528\u6237");

  const avatar = make("wx-open-data", { type: "userAvatarUrl", "default-avatar": "/images/test.png" });
  assert.equal(avatar.__qchatOpenAvatar.style.display, "inline-block");
  assert.equal(avatar.__qchatOpenImage.getAttribute("src"), "/images/test.png");
  assert.equal(avatar.__qchatOpenImage.style.display, "block");
  assert.equal(avatar.__qchatOpenSilhouette.style.display, "none");

  const silhouette = make("wx-open-data", { type: "userAvatarUrl" });
  assert.equal(silhouette.__qchatOpenImage.style.display, "none");
  assert.equal(silhouette.__qchatOpenSilhouette.style.display, "block");
});

test("button applies hover-class with start and stay timings", () => {
  const { shim, make } = setup();
  const element = make("wx-button", {
    "hover-class": "hover",
    "hover-start-time": "20",
    "hover-stay-time": "70",
  });
  const button = element.__qchatButton;
  button.dispatchEvent(new ShimEvent("touchstart"));
  assert.equal(button.classList.contains("hover"), false);
  shim.runTimers();
  assert.equal(button.classList.contains("hover"), true);
  button.dispatchEvent(new ShimEvent("touchend"));
  shim.runTimers();
  assert.equal(button.classList.contains("hover"), false);
});

test("button defaults to button-hover and stops propagation on request", () => {
  const { shim, make } = setup();
  const element = make("wx-button", { "hover-stop-propagation": "" });
  const event = new ShimEvent("touchstart");
  element.__qchatButton.dispatchEvent(event);
  assert.equal(event.propagationStopped, true);
  shim.runTimers();
  assert.equal(element.__qchatButton.classList.contains("button-hover"), true);

  const none = make("wx-button", { "hover-class": "none" });
  none.__qchatButton.dispatchEvent(new ShimEvent("touchstart"));
  shim.runTimers();
  assert.equal(none.__qchatButton.classList.contains("button-hover"), false);
});

test("button reflects the open-type contact payload for the host bridge", () => {
  const { make } = setup();
  const element = make("wx-button", {
    "open-type": "contact",
    "session-from": "test",
    "send-message-title": "t",
    "send-message-path": "/pages/index/index",
    "show-message-card": "true",
    lang: "zh_CN",
    "app-parameter": "wechat",
  });
  const data = element.__qchatButton.dataset;
  assert.equal(data.openType, "contact");
  assert.equal(data["session-from"], "test");
  assert.equal(data["send-message-title"], "t");
  assert.equal(data["send-message-path"], "/pages/index/index");
  assert.equal(data["show-message-card"], "true");
  assert.equal(data.lang, "zh_CN");
  assert.equal(data["app-parameter"], "wechat");
});

test("input reflects name, keyboard hints and the placeholder style", () => {
  const { make } = setup();
  const element = make("wx-input", {
    name: "text",
    "placeholder-style": "color:#9ca3af",
    "cursor-spacing": "10",
    "confirm-hold": "false",
    "adjust-position": "true",
    "hold-keyboard": "false",
  });
  const input = element.__qchatInput;
  assert.equal(input.name, "text");
  assert.equal(input.getAttribute("data-placeholder-style"), "color:#9ca3af");
  assert.equal(input.getAttribute("data-cursor-spacing"), "10");
  assert.equal(input.getAttribute("data-confirm-hold"), "false");
  assert.equal(input.getAttribute("data-adjust-position"), "true");
  assert.equal(input.getAttribute("data-hold-keyboard"), "false");
});

test("textarea reflects name, confirm-type and the keyboard hints", () => {
  const { make } = setup();
  const element = make("wx-textarea", {
    name: "ta",
    "show-confirm-bar": "true",
    "confirm-type": "return",
    "disable-default-padding": "",
  });
  const area = element.__qchatInput;
  assert.equal(area.name, "ta");
  assert.equal(area.getAttribute("enterkeyhint"), "return");
  assert.equal(area.getAttribute("data-show-confirm-bar"), "true");
  assert.equal(area.getAttribute("data-disable-default-padding"), "");
});

test("slider shows its value and reflects the block colour", () => {
  const { make } = setup();
  const element = make("wx-slider", { value: "30", "show-value": "", "block-color": "#ffffff" });
  assert.equal(element.__qchatSliderValue.style.display, "inline-block");
  assert.equal(element.__qchatSliderValue.textContent, "30");
  element.setAttribute("show-value", "false");
  assert.equal(element.__qchatSliderValue.style.display, "none");
});

test("label activates the control named by its for attribute", () => {
  const { shim, make } = setup();
  const checkbox = make("wx-checkbox", { value: "a" });
  checkbox.setAttribute("id", "cb-a");
  shim.document.body.appendChild(checkbox);
  const label = make("wx-label", { for: "cb-a" });
  label.shadowRoot.querySelector("label").dispatchEvent(new ShimEvent("click"));
  assert.equal(checkbox.__qchatChecked, true);
  assert.ok(checkbox.dispatched.some((entry: ShimEvent) => entry.type === "change"));
});

test("picker-view scrolls its columns to value and reports the picked indexes", () => {
  const { shim } = setup();
  const PickerView = shim.customElements.get("wx-picker-view") as any;
  const Column = shim.customElements.get("wx-picker-view-column") as any;
  const view: any = new PickerView();
  view.setAttribute("value", "[1,2]");
  view.setAttribute("indicator-style", "height:50px;");
  const first: any = new Column();
  for (let index = 0; index < 3; index += 1) first.appendChild(shim.element("wx-view"));
  const second: any = new Column();
  for (let index = 0; index < 4; index += 1) second.appendChild(shim.element("wx-view"));
  view.appendChild(first);
  view.appendChild(second);
  view.connectedCallback();
  first.connectedCallback();
  second.connectedCallback();
  assert.equal(first.scrollTop, 50); // value[0] * 50
  assert.equal(second.scrollTop, 100); // value[1] * 50
  first.scrollTop = 100;
  first.dispatchEvent(new ShimEvent("scroll"));
  shim.runTimers();
  const change = view.dispatched.filter((entry: ShimEvent) => entry.type === "change").pop();
  assert.deepEqual(plain(detailOf(change).value), [2, 2]);
  first.dispatchEvent(new ShimEvent("touchstart"));
  assert.ok(view.dispatched.some((entry: ShimEvent) => entry.type === "pickstart"));
  first.dispatchEvent(new ShimEvent("touchend"));
  assert.ok(view.dispatched.some((entry: ShimEvent) => entry.type === "pickend"));
});

test("editor is a contenteditable box with ready, input and statuschange", () => {
  const { shim, make } = setup();
  const element = make("wx-editor", {
    placeholder: "editor",
    "read-only": "false",
    "auto-height": "",
  });
  assert.equal(element.__qchatEditor.getAttribute("data-placeholder"), "editor");
  assert.equal(element.__qchatEditor.getAttribute("contenteditable"), "true");
  shim.runTimers();
  assert.ok(element.dispatched.some((entry: ShimEvent) => entry.type === "ready"));
  element.__qchatEditor.textContent = "hello";
  element.__qchatEditor.dispatchEvent(new ShimEvent("input"));
  const input = element.dispatched.filter((entry: ShimEvent) => entry.type === "input").pop();
  assert.equal(detailOf(input).text, "hello");
  element.__qchatEditor.dispatchEvent(new ShimEvent("focus"));
  assert.ok(element.dispatched.some((entry: ShimEvent) => entry.type === "statuschange" && detailOf(entry).name === "focus"));
  element.setAttribute("read-only", "true");
  assert.equal(element.__qchatEditor.getAttribute("contenteditable"), "false");
});

test("page-meta reports a snapshot, updates it and scopes teardown to its token", () => {
  const { shim, make } = setup();
  const reports: Array<{ name: string; payload: any }> = [];
  shim.window.__qchatSystemEvent = (name, payload) => {
    reports.push({ name, payload: plain(payload) });
    return undefined;
  };
  const meta = make("wx-page-meta", {
    "background-color": "#101010",
    "background-text-style": "light",
    "navigation-bar-title-text": "Chat",
    "root-font-size": "18px",
  });
  assert.equal(reports.length, 1);
  assert.equal(reports[0].name, "page-meta");
  assert.match(reports[0].payload.token, /^m[0-9]+$/);
  assert.deepEqual(reports[0].payload.meta, {
    backgroundColor: "#101010",
    backgroundTextStyle: "light",
    navigationBarTitleText: "Chat",
    rootFontSize: "18px",
  });

  const token = reports[0].payload.token;
  meta.setAttribute("navigation-bar-background-color", "#ffffff");
  assert.equal(reports.length, 2);
  assert.equal(reports[1].payload.token, token);
  assert.equal(reports[1].payload.meta.navigationBarBackgroundColor, "#ffffff");

  // The page that replaces this one starts with its own token; the old
  // element's teardown must be distinguishable.
  meta.__qchatCleanup();
  assert.deepEqual(reports[2].payload, { token, meta: null });
});

test("page-meta with no attributes reports an empty snapshot", () => {
  const { shim, make } = setup();
  const reports: Array<{ payload: any }> = [];
  shim.window.__qchatSystemEvent = (_name, payload) => {
    reports.push({ payload: plain(payload) });
    return undefined;
  };
  make("wx-page-meta");
  assert.deepEqual(reports[0].payload.meta, {});
});

test("page-meta never throws when the view has no system-event hook", () => {
  const { make } = setup();
  const meta = make("wx-page-meta", { "background-color": "#000" });
  meta.setAttribute("background-color", "#fff");
  meta.__qchatCleanup();
});

test("page-meta forwards a child navigation-bar to the host system UI", () => {
  const { shim, make } = setup();
  const reports: Array<{ meta: Record<string, unknown> }> = [];
  shim.window.__qchatSystemEvent = (_name, payload: any) => {
    reports.push({ meta: plain(payload.meta) as Record<string, unknown> });
  };
  const meta = make("wx-page-meta", { "background-color": "#101010" });
  meta.appendChild(shim.element("wx-navigation-bar", {
    title: "Inbox",
    "front-color": "#ffffff",
    "background-color": "#1f2937",
  }));
  meta.__qchatReportMeta();
  const snapshot = reports[reports.length - 1].meta;
  assert.equal(snapshot.backgroundColor, "#101010");
  assert.equal(snapshot.navigationBarTitleText, "Inbox");
  assert.equal(snapshot.navigationBarBackgroundColor, "#1f2937");
  assert.equal(snapshot.navigationBarTextStyle, "white");
});

test("view applies an animation object and reports its lifecycle", () => {
  const { shim, make } = setup();
  const view = make("wx-view", {
    animation: JSON.stringify({
      actions: [
        {
          animates: [{ type: "translateX", args: [20] }, { type: "rotate", args: [15] }],
          option: { transition: { duration: 400, timingFunction: "ease" } },
        },
      ],
    }),
  });
  assert.match(String(view.style.transform), /20px/);
  assert.match(String(view.style.transform), /15deg/);
  assert.ok(view.dispatched.some((entry: ShimEvent) => entry.type === "animationstart"));
  shim.runTimers();
  assert.ok(view.dispatched.some((entry: ShimEvent) => entry.type === "animationend"));
});

test("view composes the 3D transform and offset animation methods", () => {
  const { make } = setup();
  const view = make("wx-view", {
    animation: JSON.stringify({
      actions: [
        {
          animates: [
            { type: "translate3d", args: [1, 2, 3] },
            { type: "rotate3d", args: [1, 0, 0, 45] },
            { type: "scale3d", args: [2, 2, 2] },
            { type: "scaleZ", args: [3] },
            { type: "skew", args: [10, 20] },
            { type: "left", args: [4] },
            { type: "right", args: ["5%"] },
            { type: "top", args: [6] },
            { type: "bottom", args: [7] },
          ],
          option: { transition: { duration: 400 } },
        },
      ],
    }),
  });
  const transform = String(view.style.transform);
  assert.match(transform, /translate3d\(1px,2px,3px\)/);
  assert.match(transform, /rotate3d\(1,0,0,45deg\)/);
  assert.match(transform, /scale3d\(2,2,2\)/);
  assert.match(transform, /scaleZ\(3\)/);
  assert.match(transform, /skew\(10deg,20deg\)/);
  assert.equal(view.style.left, "4px");
  assert.equal(view.style.right, "5%");
  assert.equal(view.style.top, "6px");
  assert.equal(view.style.bottom, "7px");
});

test("view lets matrix and matrix3d replace the composed transform", () => {
  const { make } = setup();
  const matrix = make("wx-view", {
    animation: JSON.stringify({
      actions: [
        {
          animates: [
            { type: "translateX", args: [9] },
            { type: "matrix", args: [1, 0, 0, 1, 5, 6] },
          ],
          option: { transition: { duration: 400 } },
        },
      ],
    }),
  });
  assert.equal(String(matrix.style.transform), "matrix(1,0,0,1,5,6)");

  const matrix3d = make("wx-view", {
    animation: JSON.stringify({
      actions: [
        {
          animates: [
            { type: "matrix3d", args: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
          ],
          option: { transition: { duration: 400 } },
        },
      ],
    }),
  });
  assert.equal(
    String(matrix3d.style.transform),
    "matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)",
  );
});

test("navigator routes a tap through the host and emits the real result", async () => {
  const { shim, make } = setup();
  const calls: Array<{ name: string; payload: any }> = [];
  let settle: (value: unknown) => void = () => {};
  shim.window.__qchatSystemEvent = (name, payload) => {
    calls.push({ name, payload: plain(payload) });
    return new Promise((resolve) => {
      settle = resolve;
    });
  };
  const nav = make("wx-navigator", {
    url: "/pages/about/about?from=home",
    "open-type": "navigate",
    delta: "2",
  });
  const emitted: string[] = [];
  for (const type of ["success", "fail", "complete"]) {
    nav.addEventListener(type, () => emitted.push(type));
  }

  nav.dispatchEvent(new ShimEvent("click"));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "navigator");
  assert.equal(calls[0].payload.url, "/pages/about/about?from=home");
  assert.equal(calls[0].payload.openType, "navigate");
  assert.equal(calls[0].payload.delta, 2);
  assert.equal(calls[0].payload.target, "self");

  // A second tap while the host is still answering is dropped.
  nav.dispatchEvent(new ShimEvent("click"));
  assert.equal(calls.length, 1);

  settle({ ok: true });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(emitted, ["success", "complete"]);
});

test("navigator emits fail and complete when the host refuses", async () => {
  const { shim, make } = setup();
  shim.window.__qchatSystemEvent = () =>
    Promise.resolve({ ok: false, errMsg: "navigator:fail", error: { code: "NAVIGATION_INVALID_ROUTE", message: "no" } });
  const nav = make("wx-navigator", { url: "/pages/missing/missing" });
  const details: Array<{ type: string; detail: any }> = [];
  for (const type of ["success", "fail", "complete"]) {
    nav.addEventListener(type, (event: ShimEvent) => details.push({ type, detail: plain(detailOf(event)) }));
  }
  nav.dispatchEvent(new ShimEvent("click"));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(details.map((entry) => entry.type), ["fail", "complete"]);
  assert.equal(details[0].detail.ok, false);
  assert.equal(details[0].detail.error.code, "NAVIGATION_INVALID_ROUTE");
});

test("navigator drops a tap when the system-event hook is missing", () => {
  const { make } = setup();
  const nav = make("wx-navigator", { url: "/pages/about/about" });
  nav.dispatchEvent(new ShimEvent("click"));
  assert.equal(nav.dispatched.filter((entry: ShimEvent) => entry.type === "complete").length, 0);
});

test("navigator hover follows hover-class and its timings", () => {
  const { shim, make } = setup();
  shim.window.__qchatSystemEvent = () => Promise.resolve({ ok: true });
  const nav = make("wx-navigator", {
    url: "/pages/about/about",
    "hover-class": "nav-hover",
    "hover-start-time": "10",
    "hover-stay-time": "20",
  });
  nav.dispatchEvent(new ShimEvent("touchstart"));
  assert.equal(nav.classList.contains("nav-hover"), false);
  shim.runTimers();
  assert.equal(nav.classList.contains("nav-hover"), true);
  nav.dispatchEvent(new ShimEvent("touchend"));
  assert.equal(nav.classList.contains("nav-hover"), true);
  shim.runTimers();
  assert.equal(nav.classList.contains("nav-hover"), false);
});

test("navigator hover-class=none never paints and hover-stop-propagation stops the event", () => {
  const { make } = setup();
  const plainNav = make("wx-navigator", { url: "/pages/a/a", "hover-class": "none" });
  plainNav.dispatchEvent(new ShimEvent("touchstart"));
  assert.equal(plainNav.getAttribute("class"), null);

  const stopping = make("wx-navigator", { url: "/pages/a/a", "hover-stop-propagation": "true" });
  const event = new ShimEvent("touchstart", { bubbles: true });
  stopping.dispatchEvent(event);
  assert.equal(event.propagationStopped, true);
});
