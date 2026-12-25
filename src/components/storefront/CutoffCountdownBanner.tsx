"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { formatCountdown, getActiveCutoffSchedule } from "@/lib/time";

interface CutoffCountdownBannerProps {
  cutoffTimePht: string;
}

export function CutoffCountdownBanner({ cutoffTimePht }: CutoffCountdownBannerProps) {
  const [countdownText, setCountdownText] = useState<string>("--h --m --s");
  const [deliveryDate, setDeliveryDate] = useState<string>("");
  const [isPastToday, setIsPastToday] = useState(false);

  useEffect(() => {
    const update = () => {
      const schedule = getActiveCutoffSchedule(cutoffTimePht, new Date());
      setCountdownText(formatCountdown(schedule.remainingMs));
      setDeliveryDate(schedule.deliveryDate);
      setIsPastToday(schedule.isPastTodayCutoff);
    };

    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [cutoffTimePht]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C24914]/20 bg-[#FCEEE8] px-3.5 py-2.5 text-xs">
      <div className="flex items-center gap-2 text-[#1F2421]">
        <Clock className="h-4 w-4 shrink-0 text-[#C24914]" />
        <span>
          {isPastToday ? "Tonight's 7:30 PM cutoff closed — next batch " : "Order before "}
          <strong className="text-[#C24914] tabular-nums">{cutoffTimePht} PHT</strong>
          {deliveryDate ? (
            <>
              {" "}
              for <strong className="tabular-nums">{deliveryDate}</strong> morning
            </>
          ) : null}
        </span>
      </div>
      <span className="rounded-lg bg-white px-2.5 py-1 font-extrabold text-[#C24914] shadow-2xs tabular-nums">
        {countdownText}
      </span>
    </div>
  );
}
