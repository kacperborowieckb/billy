import type { PageFrame, TranscriptCursor } from "@repo/contracts/transcript";
import { useCallback, useEffect, useRef, useState } from "react";

import { answersTyping } from "./transcript-state";

const typingShownMillis = 6000;

export const useTypingSignal = () => {
  const [isTyping, setIsTyping] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const typingAfter = useRef<TranscriptCursor | undefined>(undefined);

  const show = useCallback((afterCursor: TranscriptCursor | undefined) => {
    clearTimeout(timer.current);
    typingAfter.current = afterCursor;
    setIsTyping(true);
    timer.current = setTimeout(() => setIsTyping(false), typingShownMillis);
  }, []);

  const stopWhenAnswered = useCallback((page: PageFrame) => {
    if (answersTyping(page, typingAfter.current)) {
      clearTimeout(timer.current);
      setIsTyping(false);
    }
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return { isTyping, show, stopWhenAnswered };
};
