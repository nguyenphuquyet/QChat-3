Page({
  data: { copied: "" },

  onCopy() {
    const page = this;
    wx.setClipboardData({
      data: "hello",
      success() {
        page.setData({ copied: "ok" });
      },
      fail(error) {
        page.setData({ copied: "fail:" + error.code });
      },
    });
  },
});
