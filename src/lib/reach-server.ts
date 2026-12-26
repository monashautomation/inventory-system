/** `fetch`, but a dropped connection says so in plain words instead of "Failed to fetch". */
export const reachServer = async (
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> => {
  try {
    return await fetch(input, init);
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") {
      throw cause;
    }
    throw new Error(
      "Could not reach the server. Check your connection and try again.",
      { cause },
    );
  }
};
