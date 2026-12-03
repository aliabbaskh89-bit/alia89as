import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export const Reel: React.FC<{ title: string; subtitle: string }> = ({
  title,
  subtitle,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const pop = spring({ frame, fps, config: { damping: 12 } });
  const subOpacity = interpolate(frame, [20, 40], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        background: "linear-gradient(160deg, #0b0b12 0%, #1d1b3a 100%)",
        justifyContent: "center",
        alignItems: "center",
        direction: "rtl",
        fontFamily: "sans-serif",
        color: "white",
      }}
    >
      <div
        style={{
          fontSize: 140,
          fontWeight: 800,
          transform: `scale(${pop})`,
        }}
      >
        {title}
      </div>
      <div style={{ fontSize: 64, fontWeight: 300, opacity: subOpacity, marginTop: 30 }}>
        {subtitle}
      </div>
    </AbsoluteFill>
  );
};
