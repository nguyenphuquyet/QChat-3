Page({
  data: {
    received: [],
    navigated: "",
    prevented: false,
  },

  record(name, event) {
    const current = event.currentTarget && event.currentTarget.dataset ? event.currentTarget.dataset : null;
    const target = event.target && event.target.dataset ? event.target.dataset : null;
    const entry = {
      name: name,
      type: event.type,
      current: current,
      target: target,
      currentId: event.currentTarget && event.currentTarget.id ? event.currentTarget.id : "",
      targetId: event.target && event.target.id ? event.target.id : "",
      currentTag: event.currentTarget && event.currentTarget.tagName ? event.currentTarget.tagName : "",
      detail: event.detail || {},
      mark: event.mark || {},
      touches: (event.touches || []).length,
      changedTouches: (event.changedTouches || []).length,
      firstTouch: event.touches && event.touches[0] ? event.touches[0] : null,
      firstChangedTouch: event.changedTouches && event.changedTouches[0] ? event.changedTouches[0] : null,
      timeStamp: event.timeStamp,
      hasPreventDefault: typeof event.preventDefault === "function",
      hasStopPropagation: typeof event.stopPropagation === "function",
      defaultPrevented: event.defaultPrevented === true,
      thisIsPage: typeof this.setData === "function",
    };
    this.setData({ received: this.data.received.concat([entry]) });
  },

  onParent(event) {
    this.record("parent", event);
  },

  onChild(event) {
    this.record("child", event);
  },

  onCatchParent(event) {
    this.record("catch-parent", event);
  },

  onCatchChild(event) {
    this.record("catch-child", event);
  },

  onShape(event) {
    this.record("shape", event);
  },

  onMark(event) {
    this.record("mark", event);
  },

  onTouches(event) {
    this.record("touches", event);
  },

  onPrevent(event) {
    event.preventDefault();
    event.stopPropagation();
    this.record("prevent", event);
    this.setData({ prevented: event.defaultPrevented === true });
  },

  onPing(event) {
    this.setData({ received: this.data.received.concat([{
      name: "ping",
      type: event.type,
      current: event.currentTarget && event.currentTarget.dataset ? event.currentTarget.dataset : null,
      target: event.target && event.target.dataset ? event.target.dataset : null,
      detail: event.detail || {},
      thisIsPage: typeof this.setData === "function",
    }]) });
  },

  // The exact shape from the failing Mini App: a page handler that reads
  // currentTarget.dataset.url and calls wx.navigateTo. It must not throw.
  go(event) {
    const url = event.currentTarget.dataset.url;
    this.setData({ navigated: url });
    wx.navigateTo({ url: url });
  },

  onHide() {
    getApp().globalData.lifecycle.push("index:hide");
  },
});
