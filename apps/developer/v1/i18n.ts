"use client";

/**
 * Vietnamese and English for the Developer Center.
 *
 * The English source string is the lookup key, so a sentence that has not been
 * translated yet still renders in English instead of showing a raw key. Most
 * pages are a direct `t("...")`; values that need a number or a name go through
 * `t("...").replace("{name}", value)`.
 */

import { createContext, useContext } from "react";

export type Lang = "vi" | "en";

export const LANGS: Lang[] = ["vi", "en"];

export const DEFAULT_LANG: Lang = "vi";

/** `localStorage` key; a stored value wins over [DEFAULT_LANG]. */
export const LANG_STORAGE_KEY = "qchat.developer.lang";

const VI: Record<string, string> = {
  /* Errors */
  "Your session expired. Sign in again.":
    "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
  "Your role cannot perform this action.":
    "Vai trò của bạn không được phép làm việc này.",
  "Some fields are invalid.": "Một số trường không hợp lệ.",
  "Incorrect QChat ID or password.": "Sai QChat ID hoặc mật khẩu.",
  "This account is disabled.": "Tài khoản này đã bị vô hiệu hoá.",
  "App not found.": "Không tìm thấy ứng dụng.",
  "That app id is already taken.": "App id này đã được dùng.",
  "Project not found.": "Không tìm thấy dự án.",
  "Build not found.": "Không tìm thấy bản build.",
  "This build has no package.": "Bản build này chưa có gói.",
  "Version not found.": "Không tìm thấy phiên bản.",
  "Release not found.": "Không tìm thấy bản phát hành.",
  "Crash report not found.": "Không tìm thấy báo cáo lỗi.",
  "One of the permissions is not in the catalog.":
    "Có quyền không nằm trong danh mục.",
  "Nothing changed.": "Không có gì thay đổi.",
  "Someone published to this channel first. Refresh and retry.":
    "Người khác vừa phát hành lên kênh này. Hãy làm mới rồi thử lại.",
  "That release already serves this version at this rollout.":
    "Bản phát hành đó đã phục vụ phiên bản này với tỉ lệ này.",
  "A partial rollout needs a previous version.":
    "Phát hành một phần cần có phiên bản trước.",
  "That version is revoked.": "Phiên bản đó đã bị thu hồi.",
  "A channel still serves this version.":
    "Một kênh vẫn đang phục vụ phiên bản này.",
  "The app is suspended.": "Ứng dụng đang bị tạm ngưng.",
  "The app is revoked.": "Ứng dụng đã bị thu hồi.",
  "The build queue is unavailable.": "Hàng đợi build không khả dụng.",
  "The request was blocked. Reload and retry.":
    "Yêu cầu bị chặn. Hãy tải lại trang rồi thử lại.",
  "Something went wrong.": "Đã xảy ra lỗi.",

  /* Shared chrome */
  Retry: "Thử lại",
  Refresh: "Làm mới",
  Cancel: "Huỷ",
  Save: "Lưu",
  Edit: "Sửa",
  Delete: "Xoá",
  None: "Không có",
  Actions: "Thao tác",
  Version: "Phiên bản",
  Status: "Trạng thái",
  Created: "Tạo lúc",
  Updated: "Cập nhật",
  Name: "Tên",
  Description: "Mô tả",
  Category: "Danh mục",
  "Pick the store section this app belongs to.":
    "Chọn mục trong cửa hàng cho ứng dụng này.",
  /* Store categories; the same list as `miniAppsCat*` in the mobile app. */
  Utilities: "Tiện ích",
  Social: "Mạng xã hội",
  Productivity: "Năng suất",
  Entertainment: "Giải trí",
  Education: "Giáo dục",
  Finance: "Tài chính",
  Health: "Sức khỏe",
  Shopping: "Mua sắm",
  Tools: "Công cụ",
  Games: "Trò chơi",
  News: "Tin tức",
  Travel: "Du lịch",
  Developer: "Nhà phát triển",
  Language: "Ngôn ngữ",
  "Loading…": "Đang tải…",

  /* Shell */
  Apps: "Ứng dụng",
  New: "Mới",
  "No apps yet.": "Chưa có ứng dụng nào.",
  "Sign out": "Đăng xuất",
  "No app selected": "Chưa chọn ứng dụng",
  "Create an app to add a project, upload source, run a build and publish a release to a channel.":
    "Tạo ứng dụng để thêm dự án, tải mã nguồn lên, chạy build và phát hành tới một kênh.",
  "Create an app": "Tạo ứng dụng",
  "Created {name}.": "Đã tạo {name}.",
  "App deleted.": "Đã xoá ứng dụng.",

  /* Sign in */
  "Developer Center": "Developer Center",
  "Sign in with your QChat account to build and release Mini Apps.":
    "Đăng nhập bằng tài khoản QChat để build và phát hành Mini App.",
  "QChat ID or email": "QChat ID hoặc email",
  Password: "Mật khẩu",
  "Sign in": "Đăng nhập",

  /* Create app */
  "New app": "Ứng dụng mới",
  "The app id is permanent and follows the reverse-domain pattern, e.g. acme.notes.":
    "App id là vĩnh viễn và theo dạng tên miền đảo, ví dụ acme.notes.",
  "App id": "App id",
  "lowercase letters, digits, dots or dashes":
    "chữ thường, chữ số, dấu chấm hoặc gạch ngang",
  "Create app": "Tạo ứng dụng",

  /* Workspace */
  "read-only": "chỉ đọc",
  "{count} permission declared": "đã khai báo {count} quyền",
  "{count} permissions declared": "đã khai báo {count} quyền",
  "no release": "chưa phát hành",
  Overview: "Tổng quan",
  Projects: "Dự án",
  Builds: "Build",
  Versions: "Phiên bản",
  Releases: "Phát hành",
  Permissions: "Quyền",
  Analytics: "Thống kê",
  Crashes: "Lỗi",

  /* Overview */
  "App details": "Thông tin ứng dụng",
  "The app id is immutable; name, category and links are editable.":
    "App id không thể đổi; tên, danh mục và các liên kết thì sửa được.",
  "Contact email": "Email liên hệ",
  "Support URL": "URL hỗ trợ",
  "Privacy URL": "URL quyền riêng tư",
  "Icon URL": "URL biểu tượng",
  "No description yet.": "Chưa có mô tả.",
  Contact: "Liên hệ",
  Support: "Hỗ trợ",
  Privacy: "Quyền riêng tư",
  Publication: "Xuất bản",
  "Current version": "Phiên bản hiện tại",
  "Declared permissions": "Quyền đã khai báo",
  "Next steps": "Các bước tiếp theo",
  "1. Create a project and upload its source zip.":
    "1. Tạo dự án và tải lên file zip mã nguồn.",
  "2. Start a build and read its log.": "2. Chạy build và đọc log.",
  "3. Publish the built version to a channel.":
    "3. Phát hành phiên bản đã build lên một kênh.",
  "App updated.": "Đã cập nhật ứng dụng.",
  "Danger zone": "Vùng nguy hiểm",
  "Deleting the app removes its projects, builds, versions, releases and telemetry. This cannot be undone.":
    "Xoá ứng dụng sẽ xoá luôn dự án, build, phiên bản, bản phát hành và số liệu. Không thể hoàn tác.",
  "Type {appId} to confirm": "Gõ {appId} để xác nhận",
  "Delete app": "Xoá ứng dụng",
  "Deleting…": "Đang xoá…",

  /* Projects */
  "One private source tree per project. Builds pin a source revision.":
    "Mỗi dự án là một cây mã nguồn riêng. Build gắn với một bản sửa đổi cụ thể.",
  "No projects yet. Create one and upload a source zip.":
    "Chưa có dự án nào. Hãy tạo một dự án và tải lên file zip mã nguồn.",
  "Delete project": "Xoá dự án",
  "No source uploaded.": "Chưa tải mã nguồn lên.",
  "New project": "Dự án mới",
  "The slug is immutable.": "Slug không thể đổi.",
  Slug: "Slug",
  "lowercase, starts with a letter": "chữ thường, bắt đầu bằng chữ cái",
  "Create project": "Tạo dự án",
  "Project created.": "Đã tạo dự án.",
  "Project deleted.": "Đã xoá dự án.",
  "Delete {name}? Its source revisions stay on disk.":
    "Xoá {name}? Các bản sửa đổi mã nguồn vẫn còn trên đĩa.",
  Upload: "Tải lên",
  "Upload a .zip source archive.": "Hãy tải lên file zip mã nguồn.",
  "The source zip is limited to 8 MB.": "File zip mã nguồn tối đa 8 MB.",
  "Source uploaded.": "Đã tải mã nguồn lên.",

  /* Builds */
  "The API queues a job; the worker compiles it and reports the result.":
    "API đưa job vào hàng đợi; worker biên dịch và báo kết quả.",
  Project: "Dự án",
  "Select a project…": "Chọn một dự án…",
  Build: "Build",
  "Create a project first.": "Hãy tạo dự án trước.",
  "No builds for this project yet.": "Dự án này chưa có bản build nào.",
  "Select a project.": "Chọn một dự án.",
  Source: "Nguồn",
  Attempts: "Số lần thử",
  "stop requested": "đã yêu cầu dừng",
  Log: "Log",
  Package: "Gói",
  "Build queued.": "Đã đưa build vào hàng đợi.",
  "Build cancelled.": "Đã huỷ build.",
  "Build re-queued.": "Đã đưa build vào hàng đợi lại.",
  "Build detail": "Chi tiết build",
  Close: "Đóng",
  Started: "Bắt đầu",
  Finished: "Kết thúc",
  Artifact: "Sản phẩm",
  Diagnostics: "Chẩn đoán",
  "Download package": "Tải gói",
  "(no log)": "(không có log)",

  /* Versions */
  "A successful build creates a published version. Revocation is one-way.":
    "Build thành công sẽ tạo một phiên bản đã phát hành. Thu hồi là một chiều.",
  "No versions yet. A successful build creates the first one.":
    "Chưa có phiên bản nào. Build thành công đầu tiên sẽ tạo phiên bản.",
  Notes: "Ghi chú",
  Revoke: "Thu hồi",
  "What changed in this version?": "Phiên bản này có gì thay đổi?",
  "Save notes": "Lưu ghi chú",
  "Why is this version revoked?": "Vì sao thu hồi phiên bản này?",
  "Confirm revoke": "Xác nhận thu hồi",
  "Release notes saved.": "Đã lưu ghi chú phát hành.",
  "Version revoked.": "Đã thu hồi phiên bản.",
  "Revoked: {reason}": "Đã thu hồi: {reason}",

  /* Releases */
  Channels: "Kênh",
  "One current release per channel. Below 100% the previous version serves the rest.":
    "Mỗi kênh có một bản phát hành hiện tại. Dưới 100% thì phiên bản trước phục vụ phần còn lại.",
  "Nothing published yet.": "Chưa phát hành gì.",
  Channel: "Kênh",
  Previous: "Trước đó",
  Rollout: "Tỉ lệ",
  Rollback: "Quay lại",
  Publish: "Phát hành",
  "A publish moves the channel pointer; it never rewrites a package.":
    "Phát hành chỉ dời con trỏ kênh; không bao giờ ghi lại gói.",
  "A successful build is needed before anything can be published.":
    "Cần một bản build thành công trước khi phát hành.",
  "Rollout %": "Tỉ lệ %",
  Note: "Ghi chú",
  "Release history": "Lịch sử phát hành",
  "The last 50 events, newest first.": "50 sự kiện gần nhất, mới nhất trước.",
  "Published to {channel}.": "Đã phát hành lên {channel}.",
  "Rolled back.": "Đã quay lại phiên bản trước.",
  "Roll {channel} back to {version}?": "Quay kênh {channel} về {version}?",
  "the previous version": "phiên bản trước",
  "The current version stays on disk; only the channel pointer moves.":
    "Phiên bản hiện tại vẫn còn trên đĩa; chỉ con trỏ kênh thay đổi.",
  "Why roll back?": "Vì sao quay lại?",
  day: "ngày",

  /* Permissions */
  "Permission catalog": "Danh mục quyền",
  "The contracts catalog; the same list every host enforces.":
    "Danh mục của contracts; mọi host đều áp dụng danh sách này.",
  "Save declaration": "Lưu khai báo",
  Reset: "Đặt lại",
  "What users run": "Bản người dùng đang chạy",
  "Declared (next build)": "Đã khai báo (build tới)",
  "Stable release": "Bản phát hành stable",
  "No release yet": "Chưa phát hành",
  "Added next build": "Thêm ở build tới",
  "Removed next build": "Bỏ ở build tới",
  "A declaration change only reaches users through a new build; a published package is immutable.":
    "Thay đổi khai báo chỉ tới người dùng qua một build mới; gói đã phát hành là bất biến.",
  implicit: "ngầm định",
  prompted: "hỏi người dùng",
  "Declaration saved. It applies to the next build.":
    "Đã lưu khai báo. Nó áp dụng cho build tiếp theo.",

  /* Analytics */
  "Aggregated from the six telemetry events; 1–90 days.":
    "Tổng hợp từ sáu sự kiện telemetry; 1–90 ngày.",
  "{count} day": "{count} ngày",
  Events: "Sự kiện",
  Opens: "Lượt mở",
  Errors: "Lỗi",
  "No telemetry in this window.": "Không có telemetry trong khoảng này.",
  "{count} ev · {opens} open": "{count} sự kiện · {opens} lượt mở",
  "No events.": "Không có sự kiện.",
  "Opens by version": "Lượt mở theo phiên bản",
  "No opens.": "Không có lượt mở.",
  "No error codes.": "Không có mã lỗi.",
  "last {date}": "gần nhất {date}",
  unknown: "không rõ",

  /* Crashes */
  "Grouped by fingerprint; the reporting user is never shown.":
    "Nhóm theo fingerprint; không bao giờ hiện người báo lỗi.",
  "No crashes in this window.": "Không có lỗi trong khoảng này.",
  "{count} reports in {days} days": "{count} báo cáo trong {days} ngày",
  "unknown platform": "nền tảng không rõ",
  "first {date}": "đầu tiên {date}",
  "(no stack)": "(không có stack)",
};

export function translate(lang: Lang, text: string): string {
  if (lang === "en") return text;
  return VI[text] ?? text;
}

/** Replace `{name}` and friends in one translated string. */
export function fill(
  text: string,
  values: Record<string, string | number>,
): string {
  let out = text;
  for (const [key, value] of Object.entries(values)) {
    out = out.split(`{${key}}`).join(String(value));
  }
  return out;
}

export function dateLocale(lang: Lang): string {
  return lang === "vi" ? "vi-VN" : "en-GB";
}

export const LangContext = createContext<Lang>(DEFAULT_LANG);

export function useI18n(): {
  lang: Lang;
  t: (text: string, values?: Record<string, string | number>) => string;
} {
  const lang = useContext(LangContext);
  const t = (text: string, values?: Record<string, string | number>) => {
    const translated = translate(lang, text);
    return values ? fill(translated, values) : translated;
  };
  return { lang, t };
}
