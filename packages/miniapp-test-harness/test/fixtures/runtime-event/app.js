App({
  globalData: {
    lifecycle: [],
  },
  onLaunch() {
    this.globalData.lifecycle.push("app:launch");
  },
});
