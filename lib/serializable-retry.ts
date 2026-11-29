export function isRetryableTransactionConflict(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && (error.code === "P2034" || error.code === "P2002");
}

export async function withSerializableRetry<T>(operation: () => Promise<T>, maxAttempts = 3) {
  const attempts = Math.max(1, Math.floor(maxAttempts));
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isRetryableTransactionConflict(error) || attempt === attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * attempt));
    }
  }
  throw new Error("Serializable operation exhausted its retry attempts.");
}
