/**
 * One task row.
 *
 * The page owns the list; this component only draws a task and reports what the
 * user did to it. Every property is a primitive because the render bridge
 * stringifies object and array properties, and the events carry the task id so
 * the page never has to look at component state.
 */
Component({
  properties: {
    taskid: { type: String, value: "" },
    title: { type: String, value: "" },
    tag: { type: String, value: "" },
    time: { type: String, value: "" },
    minutes: { type: Number, value: 0 },
    done: { type: Boolean, value: false },
  },

  methods: {
    onToggle: function () {
      this.triggerEvent("toggle", { id: this.data.taskid });
    },
    onOpen: function () {
      this.triggerEvent("open", { id: this.data.taskid });
    },
    onRemove: function () {
      this.triggerEvent("remove", { id: this.data.taskid });
    },
  },
});
