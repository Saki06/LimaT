type StudentCacheName = "courses" | "packages" | "dashboard";

function cacheKey(userId: string, name: StudentCacheName) {
  return `newtoz:${userId}:${name}`;
}

export function readStudentCache<T>(userId: string | undefined, name: StudentCacheName): T | null {
  if (!userId || typeof window === "undefined") return null;
  try {
    const cached = window.sessionStorage.getItem(cacheKey(userId, name));
    return cached ? JSON.parse(cached) : null;
  } catch (error) {
    console.warn(`Could not read student ${name} cache:`, error);
    return null;
  }
}

export function writeStudentCache(userId: string | undefined, name: StudentCacheName, data: unknown) {
  if (!userId || typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(cacheKey(userId, name), JSON.stringify(data));
  } catch (error) {
    console.warn(`Could not save student ${name} cache:`, error);
  }
}

const memoryCacheClearers = new Set<() => void>();

export function registerSessionCacheClearer(clearer: () => void): () => void {
  memoryCacheClearers.add(clearer);
  return () => {
    memoryCacheClearers.delete(clearer);
  };
}

export function clearStudentCaches() {
  memoryCacheClearers.forEach((clearer) => {
    try {
      clearer();
    } catch (error) {
      console.warn("Could not clear in-memory session cache:", error);
    }
  });
  if (typeof window === "undefined") return;
  try {
    const storage = window.sessionStorage;
    for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index);
      if (key && (
        key.startsWith("newtoz:") ||
        key === "newtoz_student_my_courses" ||
        key === "newtoz_student_my_packages" ||
        key.startsWith("newtoz_student_dashboard_")
      )) {
        storage.removeItem(key);
      }
    }
  } catch (error) {
    console.warn("Could not clear student caches:", error);
  }
}
