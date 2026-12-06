import { describe, expect, it } from "vitest";
import { MAX_BODY_LENGTH, MAX_SUBJECT_LENGTH } from "@/apps-script/src/logic/queue";
import { checkSubject, identicalSubjects, SENDER_MAX_BODY, SENDER_MAX_SUBJECT } from "@/utils/subjectChecks";

const codes = (s: string, known?: string[]) => checkSubject(s, known).map((f) => `${f.severity}:${f.code}`);

describe("checkSubject (FR18)", () => {
  it("passes an ordinary subject", () => {
    expect(codes("Backend engineer interested in Acme's routing work")).toEqual([]);
  });

  it("refuses fake reply and forward prefixes in any form", () => {
    for (const s of ["Re: quick question", "RE : quick question", "re:quick", "Fwd: intro", "FW: intro", "Fw[2]: intro", "AW: Frage", "WG: Frage", "TR: question"]) {
      expect(codes(s)).toContain("block:fake_reply");
    }
    expect(codes("Regarding your routing work")).toEqual([]);
    expect(codes("Rework: ideas for Acme")).toEqual([]);
  });

  it("warns above 60 characters and refuses what the sender would reject", () => {
    expect(codes("x".repeat(61))).toEqual(["warn:long"]);
    expect(codes("x".repeat(60))).toEqual([]);
    expect(codes("x".repeat(201))).toEqual(["block:too_long_for_sender"]);
    expect(codes("=HYPERLINK(1)")).toContain("block:unsafe_start");
    expect(codes("")).toEqual(["block:empty"]);
    expect(codes("two\nlines")).toContain("block:line_break");
  });

  it("warns on capitals, repeated punctuation and spam words, allowing known acronyms", () => {
    expect(codes("URGENT question about AWS")).toEqual(["warn:all_caps", "warn:spam_words"]);
    expect(checkSubject("URGENT question")[0]!.message).toContain("URGENT");
    expect(codes("Your GRPC services", ["gRPC"])).toEqual([]);
    expect(codes("Your GRPC services")).toEqual(["warn:all_caps"]);
    expect(codes("Hello!!!")).toEqual(["warn:punctuation"]);
    expect(codes("Really?!")).toEqual(["warn:punctuation"]);
    expect(codes("Great work!")).toEqual([]);
    expect(codes("A FREE idea, 100% guaranteed")).toEqual(["warn:all_caps", "warn:spam_words"]);
    expect(codes("Freelance backend work")).toEqual([]);
  });

  it("flags subjects shared by many contacts in a batch", () => {
    expect([...identicalSubjects(["a", "a", "b", "c"])]).toEqual([]);
    expect([...identicalSubjects(["a", "a", "a", "b"])]).toEqual([0, 1, 2]);
    expect([...identicalSubjects([...Array(4).fill("Same"), ...Array(6).fill(0).map((_, i) => `x${i}`)])]).toEqual([0, 1, 2, 3]);
    expect([...identicalSubjects(["A b", "a  B", "c"])]).toEqual([]);
  });

  it("mirrors the sender's limits", () => {
    expect(SENDER_MAX_SUBJECT).toBe(MAX_SUBJECT_LENGTH);
    expect(SENDER_MAX_BODY).toBe(MAX_BODY_LENGTH);
  });
});
