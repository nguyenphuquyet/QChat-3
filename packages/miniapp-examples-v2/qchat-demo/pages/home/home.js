/**
 * QChat Demo — the shell page.
 *
 * WeChat's own tab bar is a route-level feature this host does not expose to a
 * page, so the demo draws a fixed bar and switches three panes with `wx:if`.
 * That keeps `navigateTo` free for the real second page (`pages/detail`) and
 * makes every tab tap a cheap `setData`.
 *
 * The page never keeps a second copy of a task: `getApp()` owns the list and
 * this page renders `describe()` output. The detail page reads the same app
 * object, so both screens agree after any change.
 */

function buildTabs(active) {
  return [
    {
      key: "home",
      label: "Home",
      icon: "home",
      badge: active > 0 ? String(active) : "",
    },
    { key: "tasks", label: "Tasks", icon: "tasks", badge: "" },
    { key: "me", label: "Me", icon: "me", badge: "" },
  ];
}

function initialsOf(name) {
  var text = typeof name === "string" ? name.trim() : "";
  if (text.length === 0) return "Q";
  return text.slice(0, 1).toUpperCase();
}

/**
 * Page events in this host carry the dataset at the top level; the developer
 * guide documents `event.currentTarget.dataset`. Both are read so the demo runs
 * on either shape.
 */
function datasetOf(event) {
  if (!event || typeof event !== "object") return {};
  if (event.dataset && typeof event.dataset === "object") return event.dataset;
  if (event.currentTarget && event.currentTarget.dataset)
    return event.currentTarget.dataset;
  return {};
}

function detailOf(event) {
  if (!event || typeof event !== "object") return {};
  return event.detail && typeof event.detail === "object" ? event.detail : {};
}

Page({
  data: {
    statusBar: 20,
    tab: "home",
    tabs: [],
    clock: "",
    today: "",
    greeting: "Hello",
    name: "Demo user",
    initials: "D",
    subtitle: "",
    streak: 0,
    goal: 3,
    reminders: true,
    compact: false,
    stats: { total: 0, done: 0, active: 0, percent: 0 },
    doneLabel: "",
    preview: [],
    tasks: [],
    visible: [],
    filters: [],
    filter: "all",
    catalog: [],
    tags: [],
    tip: { title: "", body: "" },
    tipIndex: 0,
    draft: "",
    draftTag: "Work",
    emptyTitle: "",
    emptySub: "",
    toast: "",
    toastVisible: false,
    sheetVisible: false,
    sheetKind: "",
    sheetTitle: "",
    sheetBody: "",
    sheetConfirm: "",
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
    var tags = getApp().globalData.tags;
    this.setData({
      statusBar: bar,
      tags: tags,
      draftTag: tags[0],
    });
    this.refresh();
    this.startClock();
  },

  onShow: function () {
    this.refresh();
    this.startClock();
  },

  onHide: function () {
    this.stopClock();
    this.clearToast();
  },

  onUnload: function () {
    this.stopClock();
    this.clearToast();
  },

  // ------------------------------------------------------------ clock ----

  startClock: function () {
    var self = this;
    this.stopClock();
    this.clockTimer = setInterval(function () {
      self.tick();
    }, 1000);
    this.tick();
  },

  stopClock: function () {
    if (this.clockTimer) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
  },

  tick: function () {
    var clock = getApp().clock();
    this.setData({
      clock: clock.clock,
      today: clock.today,
      greeting: clock.greeting,
    });
  },

  // ---------------------------------------------------------- derived ----

  refresh: function () {
    var app = getApp();
    var all = app.describeAll(app.tasks());
    var stats = app.stats();
    var settings = app.settings();
    var filter = this.data.filter;
    var visible = [];
    var index;
    for (index = 0; index < all.length; index += 1) {
      var task = all[index];
      if (filter === "done" && !task.done) continue;
      if (filter === "active" && task.done) continue;
      visible.push(task);
    }
    var preview = [];
    for (index = 0; index < all.length && preview.length < 4; index += 1) {
      preview.push(all[index]);
    }
    var filters = [
      { key: "all", label: "All", count: stats.total },
      { key: "active", label: "Active", count: stats.active },
      { key: "done", label: "Done", count: stats.done },
    ];
    var emptyTitle = "No tasks yet";
    var emptySub = "Add your first task on the Home tab.";
    if (filter === "active") {
      emptyTitle = "All clear";
      emptySub = "Nothing is waiting for you.";
    } else if (filter === "done") {
      emptyTitle = "Nothing finished";
      emptySub = "Tick a task and it appears here.";
    }
    var tips = app.globalData.tips;
    var tipIndex = this.data.tipIndex % tips.length;
    this.setData({
      tasks: all,
      visible: visible,
      preview: preview,
      stats: stats,
      filters: filters,
      tabs: buildTabs(stats.active),
      name: settings.name,
      initials: initialsOf(settings.name),
      subtitle: settings.subtitle,
      streak: settings.streak,
      goal: settings.goal,
      reminders: settings.reminders,
      compact: settings.compact,
      doneLabel: stats.done + " of " + stats.total + " done",
      emptyTitle: emptyTitle,
      emptySub: emptySub,
      catalog: app.globalData.catalog,
      tags: app.globalData.tags,
      tip: tips[tipIndex],
    });
  },

  // ------------------------------------------------------------ tabs ----

  onTabTap: function (event) {
    var key = datasetOf(event).key;
    if (key !== "home" && key !== "tasks" && key !== "me") return;
    if (key === this.data.tab) return;
    this.setData({ tab: key });
    if (key === "home") this.startClock();
  },

  onGoTasks: function () {
    this.setData({ tab: "tasks", filter: "all" });
    this.refresh();
  },

  onFilterTap: function (event) {
    var key = datasetOf(event).key;
    if (key !== "all" && key !== "active" && key !== "done") return;
    this.setData({ filter: key });
    this.refresh();
  },

  // ----------------------------------------------------------- tasks ----

  onDraftInput: function (event) {
    var detail = detailOf(event);
    this.setData({
      draft: typeof detail.value === "string" ? detail.value : "",
    });
  },

  onPickTag: function (event) {
    var tag = datasetOf(event).tag;
    if (this.data.tags.indexOf(tag) === -1) return;
    this.setData({ draftTag: tag });
  },

  onAddTask: function () {
    var title = (this.data.draft || "").trim();
    if (title.length === 0) {
      this.showToast("Type a task first");
      return;
    }
    var task = getApp().addTask({
      title: title,
      tag: this.data.draftTag,
      minutes: 15,
    });
    if (!task) {
      this.showToast("That task could not be saved");
      return;
    }
    this.setData({ draft: "" });
    this.refresh();
    this.showToast("Task added");
  },

  onTemplateTap: function (event) {
    var id = datasetOf(event).id;
    var catalog = getApp().globalData.catalog;
    var picked = null;
    for (var index = 0; index < catalog.length; index += 1) {
      if (catalog[index].id === id) picked = catalog[index];
    }
    if (!picked) return;
    getApp().addTask({
      title: picked.title,
      tag: picked.tag,
      minutes: picked.minutes,
    });
    this.refresh();
    this.showToast("Added to your list");
  },

  onToggleTask: function (event) {
    var id = detailOf(event).id;
    if (typeof id !== "string" || id.length === 0) return;
    var task = getApp().toggleTask(id);
    if (!task) return;
    this.refresh();
    this.showToast(task.done ? "Marked done" : "Back on the list");
  },

  onOpenTask: function (event) {
    var id = detailOf(event).id;
    if (typeof id !== "string" || id.length === 0) return;
    wx.navigateTo({ url: "pages/detail/detail?id=" + id });
  },

  onRemoveTask: function (event) {
    var id = detailOf(event).id;
    if (typeof id !== "string" || id.length === 0) return;
    if (!getApp().removeTask(id)) return;
    this.refresh();
    this.showToast("Task removed");
  },

  // -------------------------------------------------------- settings ----

  onGoal: function (event) {
    var delta = Number(datasetOf(event).delta) || 0;
    if (delta === 0) return;
    var next = this.data.goal + delta;
    if (next < 1) {
      this.showToast("One task a day is the minimum");
      return;
    }
    if (next > 8) {
      this.showToast("Eight tasks a day is the maximum");
      return;
    }
    getApp().setSetting("goal", next);
    this.refresh();
    this.showToast("Daily goal: " + next);
  },

  onToggleSetting: function (event) {
    var name = datasetOf(event).name;
    if (name !== "reminders" && name !== "compact") return;
    var next = !getApp().settings()[name];
    getApp().setSetting(name, next);
    this.refresh();
    var label = name === "reminders" ? "Reminders" : "Compact rows";
    this.showToast(label + (next ? " on" : " off"));
  },

  // ------------------------------------------------------------ tips ----

  onNextTip: function () {
    var count = getApp().globalData.tips.length;
    if (count === 0) return;
    this.setData({ tipIndex: (this.data.tipIndex + 1) % count });
    this.refresh();
  },

  // --------------------------------------------------------- overlays ----

  showToast: function (text) {
    var self = this;
    this.clearToast();
    this.setData({ toast: text, toastVisible: true });
    this.toastTimer = setTimeout(function () {
      self.toastTimer = null;
      self.setData({ toastVisible: false });
    }, 1800);
  },

  clearToast: function () {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  },

  openSheet: function (kind, title, body, confirm) {
    this.setData({
      sheetVisible: true,
      sheetKind: kind,
      sheetTitle: title,
      sheetBody: body,
      sheetConfirm: confirm,
    });
  },

  onCloseSheet: function () {
    this.setData({ sheetVisible: false, sheetKind: "" });
  },

  onClearDone: function () {
    var done = this.data.stats.done;
    if (done === 0) {
      this.showToast("Nothing to clear");
      return;
    }
    this.openSheet(
      "clearDone",
      "Clear done tasks?",
      "This removes " +
        done +
        " finished " +
        (done === 1 ? "task" : "tasks") +
        " from the demo. It cannot be undone.",
      "Clear",
    );
  },

  onAskReset: function () {
    this.openSheet(
      "reset",
      "Reset demo data?",
      "The four sample tasks and the default settings come back, and everything else is removed.",
      "Reset",
    );
  },

  onConfirmSheet: function () {
    var kind = this.data.sheetKind;
    this.setData({ sheetVisible: false, sheetKind: "" });
    if (kind === "clearDone") {
      var removed = getApp().clearDone();
      this.refresh();
      this.showToast(
        removed + " done " + (removed === 1 ? "task" : "tasks") + " cleared",
      );
      return;
    }
    if (kind === "reset") {
      getApp().resetAll();
      this.setData({ filter: "all", tab: "home", draft: "" });
      this.refresh();
      this.showToast("Demo data reset");
    }
  },

  // ----------------------------------------------------------- about ----

  onOpenAbout: function () {
    wx.navigateTo({ url: "pages/about/about" });
  },
});
