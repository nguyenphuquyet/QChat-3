/// The legacy dashboard stays reachable until the `/api/miniapps/*` surface is
/// removed in M11. The v1 operator console is the default at `/admin`.
export const metadata = {
  title: "QChat Admin (legacy)",
  description: "The pre-v1 operator dashboard, kept until the legacy API is removed",
};

export { default } from "../../../../admin/dashboard";
