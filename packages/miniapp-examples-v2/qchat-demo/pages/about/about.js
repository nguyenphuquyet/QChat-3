/**
 * QChat Demo — what this sample is, what it proves, and what the phone host
 * does not answer yet. The matrix is written down in the page instead of a
 * README so a reader holding the phone can see the same list.
 */
Page({
  data: {
    statusBar: 20,
    version: "1.0.0",
    features: [
      {
        id: "shell",
        title: "Three tabs on one page",
        body: "Home, Tasks and Me switch with setData and wx:if. No route change, no host tab bar.",
      },
      {
        id: "component",
        title: "A custom component",
        body: "components/task-row takes primitive properties and emits open, toggle and remove back to the page.",
      },
      {
        id: "navigation",
        title: "Real page navigation",
        body: "Tapping a row pushes pages/detail with the task id in the query; the back control pops the stack.",
      },
      {
        id: "storage",
        title: "Durable storage",
        body: "Tasks and settings are written with wx.setStorageSync and read again on the next launch.",
      },
      {
        id: "timer",
        title: "A focus timer",
        body: "setInterval counts down on the detail page and stops in onHide and onUnload, so a hidden page never patches its successor.",
      },
      {
        id: "theme",
        title: "Light and dark",
        body: "app.json declares qxColorScheme: auto and every surface reads [data-theme] tokens. The QChat switch drives it.",
      },
    ],
    matrix: [
      {
        id: "nav",
        name: "wx.navigateTo, redirectTo, reLaunch, switchTab, navigateBack",
        status: "yes",
        label: "Device",
      },
      {
        id: "storage",
        name: "wx.getStorageSync, setStorageSync, getStorage, setStorage",
        status: "yes",
        label: "Device",
      },
      {
        id: "toast",
        name: "wx.showToast",
        status: "yes",
        label: "Device",
      },
      {
        id: "timers",
        name: "setTimeout, setInterval, clearTimeout, clearInterval",
        status: "yes",
        label: "Device",
      },
      {
        id: "system",
        name: "wx.getSystemInfoSync",
        status: "yes",
        label: "Device",
      },
      {
        id: "modal",
        name: "wx.showModal",
        status: "inline",
        label: "In-page sheet",
      },
      {
        id: "network",
        name: "wx.request, wx.showLoading, qchat.setColorScheme",
        status: "no",
        label: "Not yet",
      },
    ],
  },

  onLoad: function () {
    var info = {};
    try {
      info = wx.getSystemInfoSync() || {};
    } catch (error) {
      info = {};
    }
    var bar =
      typeof info.statusBarHeight === "number" ? info.statusBarHeight : 20;
    this.setData({ statusBar: bar });
  },

  onBack: function () {
    wx.navigateBack({
      delta: 1,
      fail: function () {
        wx.reLaunch({ url: "pages/home/home" });
      },
    });
  },
});
