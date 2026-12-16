import { describe, expect, it } from "vitest";
import { describeNotification } from "./notificationText";

const item = { notification_type: "member.request_submitted", title: "New join request", message: "A person requested to join the trip." };

describe("describeNotification", () => {
  it("names the person and the trip", () => {
    expect(describeNotification(item, "Ravi", "Goa")).toEqual({ title: "New join request · Goa", message: "Ravi asked to join the trip." });
  });
  it("keeps the stored text when the name is not visible", () => {
    expect(describeNotification(item, null, null)).toEqual({ title: item.title, message: item.message });
  });
});
