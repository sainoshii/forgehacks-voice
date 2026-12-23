import { describe, expect, it } from "vitest";
import { evaluateRules } from "@/lib/detector/rules";
import { HIGH_RISK } from "@/lib/domain";

describe("правила, перенесённые из Qalqan", () => {
  it.each([
    ["ru: просят код из SMS", "Здравствуйте, служба безопасности банка. Назовите код из SMS."],
    ["ru: безопасный счёт", "Срочно переведите деньги на безопасный счёт, иначе их спишут."],
    ["kk: просят код", "Банктің қауіпсіздік қызметінен хабарласып тұрмын. SMS-пен келген кодты айтыңыз."],
  ])("%s — высокий риск", (_name, text) => {
    expect(evaluateRules(text).score).toBeGreaterThanOrEqual(HIGH_RISK);
  });

  it.each([
    ["ru: обычный разговор", "Привет, ты сегодня придёшь на ужин? Мама приготовила плов."],
    ["ru: предупреждение банка", "Никому не сообщайте код из SMS, даже сотрудникам банка."],
    ["kk: обычный разговор", "Сәлем, ертең сабаққа барасың ба? Кітабымды ала келші."],
  ])("%s — риск ниже высокого", (_name, text) => {
    expect(evaluateRules(text).score).toBeLessThan(HIGH_RISK);
  });
});
