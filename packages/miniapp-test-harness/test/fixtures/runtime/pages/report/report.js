Page({
  data: {
    status: "booting",
    results: [{ name: "sync case", status: "RUN", msg: "" }],
  },
  onReady() {
    const page = this;
    setTimeout(function () {
      page.setData({
        status: "PASS: settled",
        results: [
          { name: "sync case", status: "PASS", msg: "ok" },
          { name: "async case", status: "FAIL", msg: "the page caught a failure" },
        ],
      });
    }, 10);
  },
});
