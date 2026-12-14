import { createElement } from "react";
import { render } from "@testing-library/react";
import { RadioAudioHost } from "@/components/RadioAudio/RadioAudioHost";

/** Mount the singleton radio player used by production replay. */
export function mountRadioAudioHost() {
  render(createElement(RadioAudioHost));
}