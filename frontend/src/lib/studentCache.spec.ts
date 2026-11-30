import { test, expect } from "@playwright/test";
import { clearStudentCaches, readStudentCache, writeStudentCache } from "./studentCache";

class MemoryStorage implements Storage {
  private items = new Map<string, string>();

  get length() { return this.items.size; }
  clear() { this.items.clear(); }
  getItem(key: string) { return this.items.get(key) ?? null; }
  key(index: number) { return Array.from(this.items.keys())[index] ?? null; }
  removeItem(key: string) { this.items.delete(key); }
  setItem(key: string, value: string) { this.items.set(key, value); }
}

test.describe("student session cache", () => {
  let storage: MemoryStorage;
  let originalWindow: PropertyDescriptor | undefined;

  test.beforeEach(() => {
    storage = new MemoryStorage();
    originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { value: { sessionStorage: storage }, configurable: true });
  });

  test.afterEach(() => {
    if (originalWindow) {
      Object.defineProperty(globalThis, "window", originalWindow);
    } else {
      Reflect.deleteProperty(globalThis, "window");
    }
  });

  test("isolates each cache by user and skips caching without an ID", () => {
    writeStudentCache("student-a", "courses", ["course A"]);
    writeStudentCache("student-a", "packages", ["package A"]);
    writeStudentCache("student-a", "dashboard", { score: 10 });
    writeStudentCache("student-b", "courses", ["course B"]);
    writeStudentCache(undefined, "packages", ["anonymous"]);

    expect(storage.getItem("newtoz:student-a:courses")).toBe('["course A"]');
    expect(readStudentCache("student-b", "courses")).toEqual(["course B"]);
    expect(readStudentCache("student-b", "packages")).toBeNull();
    expect(readStudentCache("student-b", "dashboard")).toBeNull();
    expect(readStudentCache(undefined, "packages")).toBeNull();
    expect(storage.length).toBe(4);
  });

  test("clears all new and legacy student caches but preserves unrelated storage", () => {
    for (const key of [
      "newtoz:student-a:courses",
      "newtoz:student-b:packages",
      "newtoz:student-b:dashboard",
      "newtoz_student_my_courses",
      "newtoz_student_my_packages",
      "newtoz_student_dashboard_cache",
      "newtoz_student_dashboard_student-a",
      "unrelated",
    ]) {
      storage.setItem(key, "value");
    }

    clearStudentCaches();
    expect(storage.length).toBe(1);
    expect(storage.getItem("unrelated")).toBe("value");
  });
});
