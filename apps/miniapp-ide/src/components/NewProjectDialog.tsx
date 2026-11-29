import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  FileCode2,
  FileJson2,
  FolderOpen,
  Info,
  LayoutTemplate,
  Loader2,
  Palette,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { isAppId, type ColorScheme } from "@qchat/miniapp-contracts";
import { useStudio } from "../lib/store";
import { api } from "../lib/api";
import { useI18n } from "../lib/useI18n";
import {
  cn,
  errorMessage,
  joinPath,
  slugify,
} from "../lib/utils";
import { Dialog, DialogHeader, Spinner } from "./ui";

const SCHEMES: ColorScheme[] = ["light", "dark", "auto"];

const LAYOUT = [
  "app.json",
  "app.js",
  "app.wxss",
  "pages/index/index.wxml",
  "pages/index/index.wxss",
  "pages/index/index.js",
  "pages/index/index.json",
];

export function NewProjectDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const settings = useStudio((state) => state.settings);
  const createProject = useStudio((state) => state.createProject);
  const desktop = api.isDesktop();
  const { t } = useI18n();

  const [name, setName] = useState("my-mini-app");
  const [appId, setAppId] = useState("com.example.my-app");
  const [appIdTouched, setAppIdTouched] = useState(false);
  const [scheme, setScheme] = useState<ColorScheme>("light");
  const [directory, setDirectory] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const defaultDirectory = useMemo(
    () => settings.projectsDir || "",
    [settings.projectsDir],
  );

  useEffect(() => {
    if (!open) return;
    setDirectory((current) => current || defaultDirectory);
    setError("");
  }, [open, defaultDirectory]);

  useEffect(() => {
    if (!open || settings.projectsDir) return;
    let cancelled = false;
    void api.defaultProjectsDir().then((path) => {
      if (!cancelled && path) setDirectory((current) => current || path);
    });
    return () => {
      cancelled = true;
    };
  }, [open, settings.projectsDir]);

  useEffect(() => {
    if (!open) return;
    setCreating(false);
    setError("");
  }, [open]);

  const slug = slugify(name);
  const nameValid = /^[a-z][a-z0-9._-]{1,40}$/.test(slug);
  const appIdValid = isAppId(appId.trim());
  const projectPath = directory && slug ? joinPath(directory, slug) : "";
  const canCreate =
    desktop && Boolean(directory) && nameValid && appIdValid && !creating;

  // Keep the id in step with the name until the developer edits it.
  useEffect(() => {
    if (appIdTouched) return;
    const candidate = `com.example.${slug.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
    setAppId(candidate.slice(0, 64));
  }, [slug, appIdTouched]);

  const create = async () => {
    if (!canCreate) return;
    setCreating(true);
    setError("");
    try {
      await createProject({
        name: name.trim(),
        directory,
        appId: appId.trim(),
        scheme,
      });
      toast.success(t("new.createdToast", { name: slug }));
      setName("my-mini-app");
      setAppIdTouched(false);
      setScheme("light");
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={creating ? () => undefined : onClose}
      width="max-w-3xl"
      closeOnBackdrop={!creating}
    >
      <DialogHeader
        icon={<Sparkles size={16} />}
        title={t("new.title")}
        subtitle={t("new.subtitle")}
        onClose={creating ? () => undefined : onClose}
      />

      <div className="grid max-h-[72vh] grid-cols-1 overflow-auto md:grid-cols-[220px_1fr]">
        <div className="border-b border-white/[0.065] p-4 md:border-b-0 md:border-r">
          <div className="label">{t("new.layout")}</div>
          <div className="rounded border border-white/[0.06] bg-black/20 p-2.5 font-mono text-[9.5px] leading-4 text-studio-400">
            {LAYOUT.map((file) => (
              <div key={file} className="flex items-center gap-1.5">
                {file.endsWith(".json") ? (
                  <FileJson2 size={10} className="text-amber-300/80" />
                ) : (
                  <FileCode2 size={10} className="text-cyan-300/80" />
                )}
                <span className="truncate">{file}</span>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded border border-white/[0.06] bg-black/20 p-3">
            <div className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-wider text-studio-500">
              <Info size={10} /> {t("new.whatHappens")}
            </div>
            <div className="mt-2 space-y-1.5 text-[9px] leading-4 text-studio-500">
              <div className="flex gap-1.5">
                <span className="text-accent-400">1</span> {t("new.what1")}
              </div>
              <div className="flex gap-1.5">
                <span className="text-accent-400">2</span> {t("new.what2")}
              </div>
              <div className="flex gap-1.5">
                <span className="text-accent-400">3</span> {t("new.what3")}
              </div>
            </div>
          </div>
        </div>

        <div className="p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="project-name">
                {t("new.name")}
              </label>
              <input
                id="project-name"
                className={cn("field", name && !nameValid && "border-rose-400/40")}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="My Mini App"
                maxLength={64}
                spellCheck={false}
                autoComplete="off"
                autoFocus
              />
              <p className="mt-1 text-[9px] text-studio-500">{t("new.nameHint")}</p>
              {slug && slug !== name ? (
                <p className="mt-1 truncate text-[9px] text-accent-300/90" title={slug}>
                  {t("new.slugPreview", { slug })}
                </p>
              ) : null}
              {!name.trim() ? (
                <p className="mt-1 text-[9px] text-rose-300/90">{t("new.nameRequired")}</p>
              ) : null}
            </div>
            <div>
              <label className="label" htmlFor="project-appid">
                {t("new.appId")}
              </label>
              <input
                id="project-appid"
                className={cn(
                  "field font-mono text-[11px]",
                  appId && !appIdValid && "border-rose-400/40",
                )}
                value={appId}
                onChange={(event) => {
                  setAppIdTouched(true);
                  setAppId(event.target.value);
                }}
                placeholder="com.example.my-app"
                maxLength={128}
                spellCheck={false}
                autoComplete="off"
              />
              <p className="mt-1 text-[9px] text-studio-500">{t("new.appIdHint")}</p>
            </div>
          </div>

          <div className="mt-4">
            <label className="label" htmlFor="project-dir">
              {t("new.location")}
            </label>
            <div className="flex gap-1.5">
              <input
                id="project-dir"
                className="field font-mono text-[10.5px]"
                value={directory}
                onChange={(event) => setDirectory(event.target.value)}
                placeholder={t("new.locationPlaceholder")}
              />
              <button
                className="btn btn-secondary h-[34px] px-2.5"
                onClick={() => {
                  void api.pickDirectory(directory || defaultDirectory).then((path) => {
                    if (path) setDirectory(path);
                  });
                }}
                title={t("new.browse")}
              >
                <FolderOpen size={13} />
              </button>
            </div>
            <p className="mt-1 truncate font-mono text-[9px] text-studio-500" title={projectPath}>
              {projectPath
                ? t("new.createsOne", { path: projectPath })
                : t("new.noDestination")}
            </p>
          </div>

          <div className="mt-4">
            <div className="mb-1.5 flex items-center gap-1.5">
              <Palette size={11} className="text-studio-500" />
              <span className="label mb-0">{t("new.scheme")}</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {SCHEMES.map((value) => {
                const selected = scheme === value;
                return (
                  <button
                    key={value}
                    className={cn(
                      "flex items-center justify-between rounded border px-2.5 py-2 text-[10px] transition",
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

          {error ? (
            <div className="mt-3 rounded border border-rose-400/25 bg-rose-400/[0.07] p-2.5 text-[10px] leading-4 text-rose-200">
              {error}
            </div>
          ) : null}

          {!desktop ? (
            <div className="mt-3 rounded border border-amber-400/20 bg-amber-400/[0.06] p-2.5 text-[9.5px] leading-4 text-amber-200/90">
              {t("new.desktopRequired")}
            </div>
          ) : null}

          <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
            <span className="flex items-center gap-1.5 text-[9px] text-studio-500">
              <LayoutTemplate size={10} className="text-accent-300" />
              {t("new.what1")}
            </span>
            <div className="flex gap-2">
              <button className="btn btn-ghost h-8 px-3" onClick={onClose} disabled={creating}>
                {t("common.cancel")}
              </button>
              <button
                className="btn btn-primary h-8 px-4"
                onClick={() => void create()}
                disabled={!canCreate}
              >
                {creating ? <Spinner size={12} /> : <ArrowRight size={12} />}
                {creating ? t("new.creating") : t("new.create")}
              </button>
            </div>
          </div>
        </div>
      </div>

      {creating ? (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-studio-950/70">
          <div className="flex flex-col items-center gap-3 rounded border border-white/10 bg-studio-900 px-8 py-6 shadow-panel">
            <Loader2 size={22} className="animate-spin text-accent-300" />
            <div className="text-[12px] font-semibold text-white">
              {t("new.creatingTitle", { name: slug || name })}
            </div>
            <div className="text-center text-[9.5px] leading-4 text-studio-500">
              {t("new.creatingHint1")}
              <br />
              {t("new.creatingHint2")}
            </div>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
