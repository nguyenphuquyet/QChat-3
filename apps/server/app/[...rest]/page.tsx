import {
  ArrowLeft,
  ArrowRight,
  Boxes,
  Download,
  Film,
  Images,
  MessageCircle,
  PackageCheck,
  ScanLine,
  Settings,
  Sticker,
  User,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { notFound } from "next/navigation";
import { readSiteLinks } from "../../src/services/site-links";
import {
  resolveDeepLink,
  type DeepLinkKind,
} from "../../src/services/deep-links";

/// Every shared link (`/u/…`, `/chat/…`, `/pay/…`) lands here. The app parses
/// the same grammar in `deep_link.dart`; this page is what a browser shows,
/// because only `qchat://` is registered with the operating system, and it
/// always offers that URL, which needs no domain verification.
export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ rest?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const icons: Record<DeepLinkKind, LucideIcon> = {
  user: UserRound,
  chat: MessageCircle,
  miniapp: Boxes,
  pay: Wallet,
  moments: Images,
  scan: ScanLine,
  settings: Settings,
  profile: User,
  friends: Users,
  stickers: Sticker,
  media: Film,
};

/// Only the two query keys the grammar carries; anything else is dropped so a
/// link cannot smuggle parameters into the app.
const sharedQueryKeys = ["channel", "authorId"] as const;

function sharedQuery(
  values: Record<string, string | string[] | undefined>,
): URLSearchParams {
  const query = new URLSearchParams();
  for (const key of sharedQueryKeys) {
    const value = values[key];
    if (typeof value === "string") query.set(key, value);
    else if (Array.isArray(value) && typeof value[0] === "string")
      query.set(key, value[0]);
  }
  return query;
}

export async function generateMetadata({ params }: PageProps) {
  const target = resolveDeepLink(
    (await params).rest ?? [],
    new URLSearchParams(),
  );
  return {
    title: target === null ? "QChat" : `${target.title} · QChat`,
    description:
      target?.detail ??
      "QChat — nhắn tin thời gian thực, khoảnh khắc, thanh toán và Mini Apps.",
  };
}

export default async function DeepLinkPage({
  params,
  searchParams,
}: PageProps) {
  const target = resolveDeepLink(
    (await params).rest ?? [],
    sharedQuery(await searchParams),
  );
  if (target === null) notFound();

  const links = await readSiteLinks();
  const android = links.find((link) => link.platform === "android")!;
  const ios = links.find((link) => link.platform === "ios")!;
  const androidReady = android.enabled && android.url.length > 0;
  const iosReady = ios.enabled && ios.url.length > 0;
  const Icon = icons[target.kind];

  const downloads = [
    {
      link: android,
      icon: Download,
      action: "Tải APK",
      ready: androidReady,
      note: "APK trong Artifacts của workflow Flutter app (qchat-android-<commit>).",
    },
    {
      link: ios,
      icon: PackageCheck,
      action: "Tải bản iOS",
      ready: iosReady,
      note: "IPA chưa ký (qchat-ios-unsigned-<commit>); cần ký trước khi cài lên iPhone.",
    },
  ];

  return (
    <div className="min-h-screen bg-[#f5f7f8] text-slate-900">
      <header className="border-b border-slate-200/70 bg-[#f5f7f8]/85 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-4">
          <a
            className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight"
            href="/"
          >
            <span className="rounded-xl bg-[#0c3b2f] p-1.5 text-emerald-300">
              <Boxes size={19} />
            </span>
            QChat
          </a>
          <a
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:border-emerald-500 hover:text-emerald-700"
            href="/"
          >
            <ArrowLeft size={15} /> Trang chủ
          </a>
        </div>
      </header>

      <main className="mx-auto flex max-w-3xl items-center px-5 py-14">
        <section className="w-full rounded-3xl border border-slate-200 bg-white p-7 shadow-xl sm:p-10">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
            <Icon size={26} />
          </span>
          <p className="mt-5 text-xs font-bold uppercase tracking-[.22em] text-emerald-700">
            Liên kết QChat
          </p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
            {target.title}
          </h1>
          <p className="mt-3 text-base leading-7 text-slate-600">
            {target.detail}
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <a
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-emerald-700"
              href={target.scheme}
            >
              Mở trong QChat <ArrowRight size={17} />
            </a>
            {androidReady && (
              <a
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-5 py-3 text-sm font-bold text-slate-700 transition hover:border-emerald-500 hover:text-emerald-700"
                href={android.url}
                rel="noreferrer"
                target="_blank"
              >
                <Download size={16} /> Tải APK
              </a>
            )}
          </div>

          <p className="mt-4 text-xs leading-5 text-slate-500">
            Trên điện thoại đã cài QChat, nút trên mở thẳng ứng dụng. Trên máy
            tính, hãy sao chép liên kết ứng dụng bên dưới và mở bằng điện thoại;
            nếu chưa cài, hãy tải ứng dụng trước rồi mở lại liên kết này.
          </p>

          <div className="mt-7 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-[11px] font-bold uppercase tracking-[.16em] text-slate-500">
              Liên kết ứng dụng
            </p>
            <code className="mt-1.5 block break-all text-sm font-semibold text-emerald-800">
              {target.scheme}
            </code>
          </div>

          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            {downloads.map(({ link, icon: DownloadIcon, action, ready }) => (
              <div
                className={`rounded-2xl border p-4 ${
                  ready ? "border-emerald-200 bg-white" : "border-slate-200 bg-slate-50/60"
                }`}
                key={link.platform}
              >
                <p className="flex items-center gap-2 text-sm font-bold">
                  <DownloadIcon
                    className={ready ? "text-emerald-700" : "text-slate-400"}
                    size={17}
                  />
                  {link.label}
                </p>
                <p className="mt-1.5 text-xs leading-5 text-slate-500">
                  {link.note || "Liên kết tải do quản trị viên cấu hình."}
                </p>
                {ready && (
                  <a
                    className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 hover:text-emerald-800"
                    href={link.url}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {action} <ArrowRight size={14} />
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl flex-col gap-2 px-5 py-8 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <p>chat.nguyenphuquyet.online · © {new Date().getFullYear()} QChat</p>
          <a className="font-semibold hover:text-emerald-700" href="/#tai-app">
            Tải ứng dụng
          </a>
        </div>
      </footer>
    </div>
  );
}
