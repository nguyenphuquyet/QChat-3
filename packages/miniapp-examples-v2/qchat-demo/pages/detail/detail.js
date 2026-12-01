/**
 * QChat Demo — one task.
 *
 * Opened with `wx.navigateTo("pages/detail/detail?id=…")`. The task itself is
 * read from `getApp()`, so a tick or a note here is the same object the list
 * renders when the user goes back.
 *
 * The focus timer is the only repeating work on this page. `onHide` and
 * `onUnload` both stop it, because `setData` writes to whichever page is on top
 * of the stack and a hidden page must not patch its successor.
 */

function formatSeconds(total) {
  var seconds = total < 0 ? 0 : total;
  var minutes = Math.floor(seconds / 60);
  var rest = seconds % 60;
  return (
    (minutes < 10 ? "0" + minutes : String(minutes)) +
    ":" +
    (rest < 10 ? "0" + rest : String(rest))
  );
}

function detailOf(event) {
  if (!event || typeof event !== "object") return {};
  return event.detail && typeof event.detail === "object" ? event.detail : {};
}

Page({
  data: {
    statusBar: 20,
    navBg: "#ffffff",
    navFg: "#0f172a",
    id: "",
    found: false,
    title: "",
    tag: "",
    done: false,
    minutes: 0,
    created: "",
    time: "",
    note: "",
    noteDraft: "",
    sheetVisible: false,
    focusTotal: 900,
    focusLeft: 900,
    focusLabel: "15:00",
    focusProgress: 0,
    focusRunning: false,
  },

  onLoad: function (query) {
    var info = {};
    try {
      info = wx.getSystemInfoSync() || {};
    } catch (error) {
      info = {};
    }
    var bar =
      typeof info.statusBarHeight === "number" ? info.statusBarHeight : 20;
    var dark = info.theme === "dark";
    this.setData({
      statusBar: bar,
      navBg: dark ? "#141c2b" : "#ffffff",
      navFg: dark ? "#e8eef8" : "#0f172a",
    });

    var id = query && typeof query.id === "string" ? query.id : "";
    this.setData({ id: id });
    var task = getApp().taskById(id);
    if (!task) return;

    var described = getApp().describe(task);
    var minutes = described.minutes > 0 ? described.minutes : 15;
    var total = Math.min(30, Math.max(1, minutes)) * 60;
    this.setData({
      found: true,
      title: described.title,
      tag: described.tag,
      done: described.done,
      minutes: described.minutes,
      created: described.created,
      time: described.time,
      note: described.note,
      noteDraft: described.note,
      focusTotal: total,
      focusLeft: total,
      focusLabel: formatSeconds(total),
    });
  },

  onHide: function () {
    this.stopFocus();
  },

  onUnload: function () {
    this.stopFocus();
  },

  // ------------------------------------------------------------ task ----

  onToggleDone: function () {
    var task = getApp().toggleTask(this.data.id);
    if (!task) return;
    this.setData({ done: task.done });
    wx.showToast({ title: task.done ? "Marked done" : "Back on the list" });
  },

  onNoteInput: function (event) {
    var detail = detailOf(event);
    this.setData({
      noteDraft: typeof detail.value === "string" ? detail.value : "",
    });
  },

  onSaveNote: function () {
    var task = getApp().updateTask(this.data.id, { note: this.data.noteDraft });
    if (!task) return;
    this.setData({ note: task.note });
    wx.showToast({ title: "Note saved" });
  },

  // ----------------------------------------------------------- focus ----

  onFocusToggle: function () {
    if (this.data.focusRunning) {
      this.stopFocus();
      this.setData({ focusRunning: false });
      return;
    }
    if (this.data.focusLeft <= 0) {
      this.setData({
        focusLeft: this.data.focusTotal,
        focusLabel: formatSeconds(this.data.focusTotal),
        focusProgress: 0,
      });
    }
    this.startFocus();
  },

  onFocusReset: function () {
    this.stopFocus();
    this.setData({
      focusLeft: this.data.focusTotal,
      focusLabel: formatSeconds(this.data.focusTotal),
      focusProgress: 0,
      focusRunning: false,
    });
  },

  startFocus: function () {
    var self = this;
    this.stopFocus();
    this.setData({ focusRunning: true });
    this.focusTimer = setInterval(function () {
      var left = self.data.focusLeft - 1;
      if (left <= 0) {
        self.stopFocus();
        self.setData({
          focusLeft: 0,
          focusLabel: "00:00",
          focusProgress: 100,
          focusRunning: false,
        });
        wx.showToast({ title: "Focus session complete" });
        return;
      }
      var total = self.data.focusTotal || 1;
      self.setData({
        focusLeft: left,
        focusLabel: formatSeconds(left),
        focusProgress: Math.round(((total - left) / total) * 100),
      });
    }, 1000);
  },

  stopFocus: function () {
    if (this.focusTimer) {
      clearInterval(this.focusTimer);
      this.focusTimer = null;
    }
  },

  // ------------------------------------------------------- navigation ----

  onBack: function () {
    wx.navigateBack({
      delta: 1,
      fail: function () {
        wx.reLaunch({ url: "pages/home/home" });
      },
    });
  },

  onAskRemove: function () {
    this.setData({ sheetVisible: true });
  },

  onCloseSheet: function () {
    this.setData({ sheetVisible: false });
  },

  onConfirmRemove: function () {
    this.setData({ sheetVisible: false });
    if (getApp().removeTask(this.data.id)) this.onBack();
  },
});
