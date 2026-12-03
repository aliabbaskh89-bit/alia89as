import React from "react";
import { Composition } from "remotion";
import { Reel } from "./Reel";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      {/* ريل عمودي 1080x1920 — 30 فريم بالثانية — 5 ثواني */}
      <Composition
        id="Reel"
        component={Reel}
        durationInFrames={150}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ title: "علي عباس", subtitle: "مونتاج بالكود" }}
      />
    </>
  );
};
