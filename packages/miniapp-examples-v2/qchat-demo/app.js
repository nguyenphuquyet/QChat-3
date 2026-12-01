/**
 * QChat Demo — app-level state.
 *
 * Every task and preference lives here and is written through
 * `wx.setStorageSync`, the one storage path this device host answers
 * synchronously. Pages read it with `getApp()` and never keep their own copy,
 * so the list, the home summary and the detail page cannot disagree.
 */

var TASKS_KEY = "qchat.demo.tasks.v1";
var SETTINGS_KEY = "qchat.demo.settings.v1";

var TAGS = ["Work", "Personal", "Study", "Health"];

var MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

var TEMPLATES = [
  {
    id: "tpl-inbox",
    badge: "IN",
    tone: "green",
    title: "Clear the inbox",
    tag: "Work",
    minutes: 15,
  },
  {
    id: "tpl-plan",
    badge: "PL",
    tone: "blue",
    title: "Plan tomorrow",
    tag: "Work",
    minutes: 10,
  },
  {
    id: "tpl-walk",
    badge: "WK",
    tone: "amber",
    title: "Take a 20 minute walk",
    tag: "Health",
    minutes: 20,
  },
  {
    id: "tpl-read",
    badge: "RD",
    tone: "violet",
    title: "Read ten pages",
    tag: "Study",
    minutes: 15,
  },
  {
    id: "tpl-water",
    badge: "WT",
    tone: "cyan",
    title: "Drink a glass of water",
    tag: "Health",
    minutes: 5,
  },
  {
    id: "tpl-call",
    badge: "CL",
    tone: "rose",
    title: "Call someone you miss",
    tag: "Personal",
    minutes: 10,
  },
];

var TIPS = [
  {
    id: "tip-one",
    title: "Small beats perfect",
    body: "A ten minute task you finish today is worth more than a perfect plan for tomorrow.",
  },
  {
    id: "tip-two",
    title: "One list, three things",
    body: "Pick the three tasks that matter. The rest can wait without guilt.",
  },
  {
    id: "tip-three",
    title: "Make it visible",
    body: "A task you can see is a task you are far more likely to finish.",
  },
];

function pad(value) {
  return value < 10 ? "0" + value : String(value);
}

function formatClock(date) {
  return (
    pad(date.getHours()) +
    ":" +
    pad(date.getMinutes()) +
    ":" +
    pad(date.getSeconds())
  );
}

function formatToday(date) {
  return (
    WEEKDAYS[date.getDay()] +
    ", " +
    date.getDate() +
    " " +
    MONTHS[date.getMonth()]
  );
}

function formatDay(timestamp) {
  var date = new Date(timestamp);
  var now = new Date();
  if (date.toDateString() === now.toDateString()) return "Today";
  var yesterday = new Date(now.getTime() - 86400000);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return MONTHS[date.getMonth()] + " " + date.getDate();
}

function formatMoment(timestamp) {
  var date = new Date(timestamp);
  return (
    date.getDate() +
    " " +
    MONTHS[date.getMonth()] +
    " " +
    date.getFullYear() +
    ", " +
    pad(date.getHours()) +
    ":" +
    pad(date.getMinutes())
  );
}

function greetingFor(hour) {
  if (hour < 5) return "Still up?";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function nextId(prefix) {
  return (
    prefix +
    "-" +
    Date.now().toString(36) +
    "-" +
    Math.floor(Math.random() * 1679616).toString(36)
  );
}

function toTask(raw) {
  if (!raw || typeof raw !== "object") return null;
  var title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (title.length === 0) return null;
  var tag = TAGS.indexOf(raw.tag) >= 0 ? raw.tag : TAGS[0];
  var minutes =
    typeof raw.minutes === "number" && raw.minutes > 0
      ? Math.min(180, Math.round(raw.minutes))
      : 15;
  var note = typeof raw.note === "string" ? raw.note.slice(0, 280) : "";
  return {
    id: typeof raw.id === "string" && raw.id.length > 0 ? raw.id : nextId("t"),
    title: title.slice(0, 80),
    tag: tag,
    done: raw.done === true,
    minutes: minutes,
    note: note,
    createdAt:
      typeof raw.createdAt === "number" && raw.createdAt > 0
        ? raw.createdAt
        : Date.now(),
  };
}

function defaultSettings() {
  return {
    name: "Demo user",
    subtitle: "Everything here stays on this phone",
    goal: 3,
    reminders: true,
    compact: false,
    streak: 4,
  };
}

function seedTasks() {
  var now = Date.now();
  return [
    {
      id: "seed-plan",
      title: "Plan the day",
      tag: "Work",
      done: true,
      minutes: 10,
      note: "Three things, no more.",
      createdAt: now - 3 * 3600000,
    },
    {
      id: "seed-walk",
      title: "Walk before lunch",
      tag: "Health",
      done: false,
      minutes: 20,
      note: "",
      createdAt: now - 2 * 3600000,
    },
    {
      id: "seed-read",
      title: "Read ten pages",
      tag: "Study",
      done: false,
      minutes: 15,
      note: "Chapter four is the interesting one.",
      createdAt: now - 26 * 3600000,
    },
    {
      id: "seed-call",
      title: "Call Minh",
      tag: "Personal",
      done: true,
      minutes: 10,
      note: "",
      createdAt: now - 30 * 3600000,
    },
  ];
}

App({
  globalData: {
    tasks: [],
    settings: defaultSettings(),
    tags: TAGS,
    catalog: TEMPLATES,
    tips: TIPS,
  },

  onLaunch: function () {
    this.globalData.settings = this.readSettings();
    var stored = this.readSync(TASKS_KEY);
    var isList = Object.prototype.toString.call(stored) === "[object Array]";
    if (!isList) {
      // First launch: seed once and write it, so a second launch reads the same
      // list. An empty stored array is a real empty list, not a missing one.
      this.globalData.tasks = seedTasks();
      this.persistTasks();
      return;
    }
    var list = [];
    for (var index = 0; index < stored.length; index += 1) {
      var task = toTask(stored[index]);
      if (task) list.push(task);
    }
    this.globalData.tasks = list;
  },

  readSync: function (key) {
    try {
      var value = wx.getStorageSync(key);
      if (value === "" || value === undefined || value === null) return null;
      return value;
    } catch (error) {
      return null;
    }
  },

  writeSync: function (key, value) {
    try {
      wx.setStorageSync(key, value);
      return true;
    } catch (error) {
      return false;
    }
  },

  readSettings: function () {
    var base = defaultSettings();
    var raw = this.readSync(SETTINGS_KEY);
    if (!raw || typeof raw !== "object") return base;
    if (typeof raw.name === "string" && raw.name.length > 0)
      base.name = raw.name.slice(0, 32);
    if (typeof raw.subtitle === "string" && raw.subtitle.length > 0) {
      base.subtitle = raw.subtitle.slice(0, 80);
    }
    if (typeof raw.goal === "number")
      base.goal = Math.min(8, Math.max(1, Math.round(raw.goal)));
    if (typeof raw.streak === "number")
      base.streak = Math.min(999, Math.max(0, Math.round(raw.streak)));
    base.reminders = raw.reminders !== false;
    base.compact = raw.compact === true;
    return base;
  },

  persistTasks: function () {
    return this.writeSync(TASKS_KEY, this.globalData.tasks);
  },

  persistSettings: function () {
    return this.writeSync(SETTINGS_KEY, this.globalData.settings);
  },

  tasks: function () {
    return this.globalData.tasks;
  },

  settings: function () {
    return this.globalData.settings;
  },

  taskById: function (id) {
    var tasks = this.globalData.tasks;
    for (var index = 0; index < tasks.length; index += 1) {
      if (tasks[index].id === id) return tasks[index];
    }
    return null;
  },

  addTask: function (options) {
    var source = options || {};
    var task = toTask({
      id: nextId("t"),
      title: source.title,
      tag: source.tag,
      minutes: source.minutes,
      note: source.note,
      createdAt: Date.now(),
    });
    if (!task) return null;
    this.globalData.tasks.unshift(task);
    this.persistTasks();
    return task;
  },

  toggleTask: function (id) {
    var task = this.taskById(id);
    if (!task) return null;
    task.done = !task.done;
    this.persistTasks();
    return task;
  },

  removeTask: function (id) {
    var tasks = this.globalData.tasks;
    for (var index = 0; index < tasks.length; index += 1) {
      if (tasks[index].id === id) {
        tasks.splice(index, 1);
        this.persistTasks();
        return true;
      }
    }
    return false;
  },

  clearDone: function () {
    var tasks = this.globalData.tasks;
    var kept = [];
    var removed = 0;
    for (var index = 0; index < tasks.length; index += 1) {
      if (tasks[index].done) removed += 1;
      else kept.push(tasks[index]);
    }
    this.globalData.tasks = kept;
    if (removed > 0) this.persistTasks();
    return removed;
  },

  updateTask: function (id, patch) {
    var task = this.taskById(id);
    if (!task) return null;
    var source = patch || {};
    if (typeof source.title === "string" && source.title.trim().length > 0) {
      task.title = source.title.trim().slice(0, 80);
    }
    if (typeof source.note === "string") task.note = source.note.slice(0, 280);
    if (TAGS.indexOf(source.tag) >= 0) task.tag = source.tag;
    if (typeof source.done === "boolean") task.done = source.done;
    if (typeof source.minutes === "number" && source.minutes > 0) {
      task.minutes = Math.min(180, Math.round(source.minutes));
    }
    this.persistTasks();
    return task;
  },

  setSetting: function (name, value) {
    var settings = this.globalData.settings;
    if (
      name !== "goal" &&
      name !== "reminders" &&
      name !== "compact" &&
      name !== "name" &&
      name !== "subtitle" &&
      name !== "streak"
    ) {
      return settings;
    }
    settings[name] = value;
    this.persistSettings();
    return settings;
  },

  resetAll: function () {
    this.globalData.tasks = seedTasks();
    this.globalData.settings = defaultSettings();
    this.persistTasks();
    this.persistSettings();
    return this.globalData.tasks;
  },

  stats: function () {
    var tasks = this.globalData.tasks;
    var total = tasks.length;
    var done = 0;
    for (var index = 0; index < tasks.length; index += 1) {
      if (tasks[index].done) done += 1;
    }
    return {
      total: total,
      done: done,
      active: total - done,
      percent: total === 0 ? 0 : Math.round((done / total) * 100),
    };
  },

  /** A task with the labels a page renders, so date code lives in one file. */
  describe: function (task) {
    if (!task) return null;
    return {
      id: task.id,
      title: task.title,
      tag: task.tag,
      done: task.done,
      minutes: task.minutes,
      note: task.note,
      time: formatDay(task.createdAt),
      created: formatMoment(task.createdAt),
    };
  },

  describeAll: function (list) {
    var out = [];
    for (var index = 0; index < list.length; index += 1) {
      out.push(this.describe(list[index]));
    }
    return out;
  },

  clock: function () {
    var now = new Date();
    return {
      clock: formatClock(now),
      today: formatToday(now),
      greeting: greetingFor(now.getHours()),
    };
  },
});
