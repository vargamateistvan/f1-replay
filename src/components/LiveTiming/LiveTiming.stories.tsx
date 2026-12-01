import type { Meta, StoryObj } from "@storybook/react-vite";
import { LiveTiming } from "./LiveTiming";
import {
  SAMPLE_CHART_TIME_MS,
  SAMPLE_DRIVERS,
  SAMPLE_INTERVALS,
  SAMPLE_LAPS,
  SAMPLE_PITS,
  SAMPLE_POSITIONS,
  SAMPLE_START_MS,
  SAMPLE_STINTS,
} from "../../../.storybook/resultsFixtures";

const meta = {
  title: "Racing/Live timing",
  component: LiveTiming,
  args: {
    drivers: SAMPLE_DRIVERS,
    positions: SAMPLE_POSITIONS,
    intervals: SAMPLE_INTERVALS,
    laps: SAMPLE_LAPS,
    pits: SAMPLE_PITS,
    stints: SAMPLE_STINTS,
    sessionStartMs: SAMPLE_START_MS,
    sessionTimeMs: SAMPLE_CHART_TIME_MS,
    sessionName: "Race",
    dense: true,
    fullWidthTable: true,
  },
} satisfies Meta<typeof LiveTiming>;
export default meta;
type Story = StoryObj<typeof meta>;

export const DriverTracker: Story = {};
export const OpeningStint: Story = {
  args: { sessionTimeMs: SAMPLE_CHART_TIME_MS / 2 },
};
