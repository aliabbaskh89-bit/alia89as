import React from "react";
import { Composition } from "remotion";
import { Reel } from "./Reel";
import { AliReel } from "./ali/AliReel";
import edl from "./edl.json";

export const RemotionRoot: React.FC = () => (
  <>
    {/* ريل المقدمة — ستايل علي: 1080x1920، 30 فريم، 25 ثانية */}
    <Composition id="AliReel" component={AliReel} durationInFrames={edl.duration} fps={edl.fps} width={1080} height={1920} />
    <Composition id="Reel" component={Reel} durationInFrames={150} fps={30} width={1080} height={1920}
      defaultProps={{ title: "علي عباس", subtitle: "مونتاج بالكود" }} />
  </>
);
