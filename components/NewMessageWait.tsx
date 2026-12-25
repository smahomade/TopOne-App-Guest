import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

type NewMessageWaitProps = {
  // There's a chat in the list above that they can still write in
  canAddToLast: boolean;
  endsAt: number;
  onEnd: () => void;
};

const WAIT_TEXT = 'Please wait before sending another new message.';
const ADD_TEXT = 'Or add to your last one above.';

const getSecondsLeft = (endsAt: number) => Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));

/**
 * Why the message box is switched off, with a timer until it's back. It counts
 * by itself, so the rest of the page isn't drawn again every second.
 */
const NewMessageWait = ({ canAddToLast, endsAt, onEnd }: NewMessageWaitProps) => {
  const [secondsLeft, setSecondsLeft] = useState(() => getSecondsLeft(endsAt));
  const onEndRef = useRef(onEnd);

  useEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = () => {
      const left = getSecondsLeft(endsAt);
      setSecondsLeft(left);

      if (left === 0) {
        onEndRef.current();
        return;
      }

      // Right as the next second starts, so none is skipped or shown twice.
      timer = setTimeout(tick, (endsAt - Date.now()) % 1000 || 1000);
    };

    tick();

    return () => clearTimeout(timer);
  }, [endsAt]);

  const minutesLeft = Math.ceil(secondsLeft / 60);

  return (
    <View
      accessible
      accessibilityRole="timer"
      accessibilityLabel={[
        WAIT_TEXT,
        `${minutesLeft} ${minutesLeft === 1 ? 'minute' : 'minutes'} left.`,
        ...(canAddToLast ? [ADD_TEXT] : []),
      ].join(' ')}
      className="mb-3 flex-row items-center px-4"
      style={{ columnGap: 12 }}
    >
      <View className="flex-1">
        <Text className="font-psemibold text-sm text-[#B3261E]" maxFontSizeMultiplier={1.6}>{WAIT_TEXT}</Text>
        {canAddToLast ? (
          <Text className="mt-1 font-pregular text-xs text-muted" maxFontSizeMultiplier={1.6}>{ADD_TEXT}</Text>
        ) : null}
      </View>
      <Text
        className="font-pbold text-[#B3261E]"
        maxFontSizeMultiplier={1.4}
        style={{ fontSize: 22, fontVariant: ['tabular-nums'] }}
      >
        {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
      </Text>
    </View>
  );
};

export default NewMessageWait;
