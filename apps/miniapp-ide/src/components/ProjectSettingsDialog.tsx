import { useEffect, useState } from "react";
import { Check, FileJson2, Info, Save, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { COLOR_SCHEMES, PERMISSIONS, type ColorScheme, type Permission } from "@qchat/miniapp-contracts";
import { useStudio } from "../lib/store";
import { readBinding } from "../lib/miniapp-project";
import { useI18n } from "../lib/useI18n";
import { cn, errorMessage, joinPath } from "../lib/utils";
import { api } from "../lib/api";
import { Dialog, DialogHeader, Spinner } from "./ui";

export function ProjectSettingsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const project = useStudio((state) => state.project);
  const saveProjectSettings = useStudio((state) => state.saveProjectSettings);
  const saveProjectPermissions = useStudio((state) => state.saveProjectPermissions);
  const [title, setTitle] = useState("");
  const [scheme, setScheme] = useState<ColorScheme>("light");
  const [appId, setAppId] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { t } = useI18n();

  const projectPath = project?.path ?? null;

  // Seed the draft when the dialog opens or the project changes. Watching the
  // whole meta object would wipe typing every time the disk watcher re-reads
  // app.json.
  useEffect(() => {
    if (!open || !project?.mini) return;
    setTitle(project.mini.title);
    setScheme(project.mini.scheme);
    setPermissions(project.binding?.permissions ?? []);
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectPath]);

  useEffect(() => {
    if (!open || !projectPath) return;
    let cancelled = false;
    void api
      .readText(joinPath(projectPath, ".qchat", "project.json"))
      .then((text) => {
        if (cancelled) return;
        const binding = readBinding(text);
        setAppId(binding.appId ?? null);
        setPermissions(binding.permissions ?? []);
      })
      .catch(() => {
        if (!cancelled) {
          setAppId(null);
          setPermissions([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, projectPath]);

  if (!project?.mini) return null;

  const titleValid = title.trim().length > 0 && title.length <= 64;
  const canSave = titleValid && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError("");
    try {
      await saveProjectPermissions(permissions);
      await saveProjectSettings({ title: title.trim(), scheme });
      toast.success(t("psettings.updated"));
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} width="max-w-2xl">
      <DialogHeader
        icon={<FileJson2 size={16} />}
        title={t("psettings.title")}
        subtitle={t("psettings.subtitle")}
        onClose={onClose}
      />

      <div className="max-h-[70vh] overflow-auto p-5">
        <div className="mb-4 flex flex-wrap gap-1.5">
          <span className="chip chip-accent">app.json</span>
          {appId ? <span className="chip chip-mint">{appId}</span> : null}
          <span className="chip">
            {t("psettings.routes")}: {project.mini.routes.length}
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="app-json-title">
              {t("psettings.name")}
            </label>
            <input
              id="app-json-title"
              className={cn("field", !titleValid && "border-rose-400/40")}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={64}
            />
          </div>
          <div>
            <span className="label">{t("new.scheme")}</span>
            <div className="grid grid-cols-3 gap-1.5">
              {COLOR_SCHEMES.map((value) => {
                const selected = scheme === value;
                return (
                  <button
                    key={value}
                    className={cn(
                      "flex items-center justify-between rounded border px-2 py-2 text-[10px] transition",
                      selected
                        ? "border-accent-500/40 bg-accent-500/[0.09] text-accent-200"
                        : "border-white/[0.06] bg-white/[0.015] text-studio-300 hover:border-white/12",
                    )}
                    onClick={() => setScheme(value)}
                  >
                    {t(`new.scheme.${value}`)}
                    {selected ? <Check size={10} className="text-accent-300" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="label mb-0">{t("psettings.routes")}</span>
            <span className="text-[9px] text-studio-500">{project.mini.routes.length}</span>
          </div>
          <div className="rounded border border-white/[0.06] bg-black/20 p-2 font-mono text-[10px] leading-5 text-studio-300">
            {project.mini.routes.map((route) => (
              <div key={route} className="truncate">
                {route}
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="label mb-0">{t("psettings.permissions")}</span>
            <span className="text-[9px] text-studio-500">
              {t("common.permissions", { count: permissions.length })}
            </span>
          </div>
          <div className="grid gap-1 sm:grid-cols-2">
            {PERMISSIONS.map((permission) => {
              const checked = permissions.includes(permission);
              return (
                <button
                  key={permission}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded border px-2 py-1.5 text-left transition",
                    checked
                      ? "border-accent-500/35 bg-accent-500/[0.07]"
                      : "border-white/[0.06] bg-white/[0.015] hover:border-white/12",
                  )}
                  onClick={() =>
                    setPermissions((previous) =>
                      previous.includes(permission)
                        ? previous.filter((entry) => entry !== permission)
                        : [...previous, permission],
                    )
                  }
                >
                  <span className="min-w-0">
                    <span
                      className={cn(
                        "block truncate text-[10px]",
                        checked ? "text-accent-100" : "text-studio-300",
                      )}
                    >
                      {t(`perms.${permission}`, undefined, permission)}
                    </span>
                    <span className="block truncate font-mono text-[8px] text-studio-600">
                      {permission}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border",
                      checked
                        ? "border-accent-400/50 bg-accent-500/20 text-accent-200"
                        : "border-white/15 text-transparent",
                    )}
                  >
                    <Check size={9} />
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-2 text-[9px] leading-4 text-studio-500">
            {t("psettings.permissionsHint")}
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2 rounded border border-white/[0.06] bg-white/[0.02] p-2.5 text-[9px] leading-4 text-studio-500">
          <Info size={11} className="mt-0.5 shrink-0" />
          {t("psettings.serverNote")}
        </div>

        {error ? (
          <div className="mt-3 rounded border border-rose-400/25 bg-rose-400/[0.07] p-2.5 text-[10px] leading-4 text-rose-200">
            {error}
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-white/[0.065] px-5 py-3">
        <span className="flex items-center gap-1.5 text-[9px] text-studio-500">
          <Sparkles size={10} className="text-accent-300" /> {t("psettings.changesNote")}
        </span>
        <div className="flex gap-2">
          <button className="btn btn-ghost h-8 px-3" onClick={onClose} disabled={saving}>
            {t("common.cancel")}
          </button>
          <button className="btn btn-primary h-8 px-4" onClick={() => void save()} disabled={!canSave}>
            {saving ? <Spinner size={11} /> : <Save size={11} />} {t("psettings.save")}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
