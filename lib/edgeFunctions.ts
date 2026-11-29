import { supabase } from './supabase';

export async function invokeEdge<T>(
  name: string,
  body: object,
  timeoutMs = 12000
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const invokePromise = supabase.functions.invoke(name, { body });
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Request to ${name} timed out after ${Math.round(timeoutMs / 1000)}s`)),
        timeoutMs
      );
    });

    const { data, error } = await Promise.race([invokePromise, timeoutPromise]);
    if (error) {
      throw new Error(error.message || `Failed to call ${name}`);
    }
    return data as T;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
