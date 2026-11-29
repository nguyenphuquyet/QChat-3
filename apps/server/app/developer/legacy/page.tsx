/// The legacy dashboard stays reachable until the `/api/miniapps/*` surface is
/// removed in M11. The v1 Developer Center is the default at `/developer`.
export const metadata = {
  title: "QChat Developer Center (legacy)",
  description: "The pre-v1 dashboard, kept until the legacy API is removed",
};

export { default } from "../../../../developer/dashboard";
