import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { RadioPlayback, RadioWaveProgress } from "./RadioPlayback";

function Demo({ startPlaying = false }: { startPlaying?: boolean }) {
  const [playing, setPlaying] = useState(startPlaying);
  return (
    <div className="bg-surface p-6">
      <RadioPlayback
        src={`${import.meta.env.BASE_URL}sounds/radio-intro.mp3`}
        playing={playing}
        onToggle={() => setPlaying((value) => !value)}
        onEnded={() => setPlaying(false)}
      />
    </div>
  );
}

const meta = {
  title: "Racing/Radio playback",
  component: Demo,
} satisfies Meta<typeof Demo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Idle: Story = {};
export const Playing: Story = { args: { startPlaying: true } };

export const Progress: Story = {
  render: () => (
    <div className="flex items-center gap-3 bg-surface p-6">
      {[0, 0.35, 0.7, 1].map((progress) => (
        <span
          key={progress}
          className="inline-flex h-6 w-[64px] items-center gap-1.5 rounded-sm border border-f1red px-2 text-fg"
        >
          <span className="relative h-3.5 min-w-0 flex-1 overflow-hidden">
            <RadioWaveProgress progress={progress} />
          </span>
        </span>
      ))}
    </div>
  ),
};
