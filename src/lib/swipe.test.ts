import { describe, expect, it } from "vitest";
import { swipeStep } from "./swipe";

describe("swipeStep",()=>{
  it("swiping left goes to the next screen and right goes back",()=>{
    expect(swipeStep(-120,10,200)).toBe(1);
    expect(swipeStep(120,-10,200)).toBe(-1);
  });
  it("ignores scrolling, taps and slow drags",()=>{
    expect(swipeStep(-90,80,200)).toBe(0);
    expect(swipeStep(-30,0,100)).toBe(0);
    expect(swipeStep(-200,0,900)).toBe(0);
  });
});
