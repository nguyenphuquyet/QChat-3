Component({
  properties: {
    label: { type: String, value: "" },
  },
  data: {
    taps: 0,
  },
  methods: {
    onInner(event) {
      const current = event.currentTarget && event.currentTarget.dataset ? event.currentTarget.dataset : null;
      this.setData({ taps: this.data.taps + 1 });
      this.triggerEvent("ping", {
        inner: current,
        count: this.data.taps,
      });
    },
  },
});
