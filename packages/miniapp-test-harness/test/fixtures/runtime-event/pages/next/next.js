Page({
  data: {
    loaded: false,
    query: {},
    lifecycle: [],
  },

  onLoad(query) {
    const app = getApp();
    app.globalData.lifecycle.push("next:load");
    this.setData({
      loaded: true,
      query: query,
      lifecycle: app.globalData.lifecycle.slice(),
    });
  },

  onShow() {
    getApp().globalData.lifecycle.push("next:show");
  },
});
