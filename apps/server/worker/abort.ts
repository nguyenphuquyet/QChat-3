/** Why a build was stopped before it finished. The compile process is killed, so
 * the reason travels as a plain object on `AbortSignal.reason`. */
export type BuildAbort = { code: string; message: string };

export function abortReason(signal: AbortSignal): BuildAbort {
  const reason: unknown = signal.reason;
  if (
    reason !== null &&
    typeof reason === "object" &&
    typeof (reason as BuildAbort).code === "string" &&
    typeof (reason as BuildAbort).message === "string"
  )
    return reason as BuildAbort;
  return { code: "BUILD_ABORTED", message: "The build was stopped." };
}
