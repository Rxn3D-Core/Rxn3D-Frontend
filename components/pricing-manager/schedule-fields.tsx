"use client"

import { useTranslation } from "react-i18next"
import { checkSchedule, minScheduleDate, type ScheduleInput } from "@/lib/pricing-manager/schedule"
import { timeZoneLabel } from "@/lib/timezone"

interface ScheduleFieldsProps {
  value: ScheduleInput
  onChange: (value: ScheduleInput) => void
  /** The lab's IANA zone (RXN-123). */
  timeZone: string
  idPrefix: string
}

/** Date and time in the lab's own zone, with the zone named next to the inputs. */
export function ScheduleFields({ value, onChange, timeZone, idPrefix }: ScheduleFieldsProps) {
  const { t } = useTranslation()
  const check = checkSchedule(value, timeZone)
  const touched = !!value.date || !!value.time
  const error =
    touched && !check.ok
      ? check.reason === "past"
        ? t("pricingManager.schedule.past", "Choose a time in the future.")
        : check.reason === "incomplete"
          ? t("pricingManager.schedule.incomplete", "Choose a date and a time.")
          : t("pricingManager.schedule.invalid", "That date or time is not valid.")
      : null
  const input =
    "h-11 rounded-lg border-[1.5px] border-[#E0E0E0] bg-white px-3 text-base focus:border-[#1162A8] focus:outline-none focus:shadow-[0_0_0_4px_rgba(17,98,168,0.15)]"
  return (
    <div className="flex flex-col gap-2" data-testid={`${idPrefix}-fields`}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-base font-medium text-gray-800" htmlFor={`${idPrefix}-date`}>
          {t("pricingManager.schedule.date", "Date")}
          <input
            id={`${idPrefix}-date`}
            type="date"
            min={minScheduleDate(timeZone)}
            value={value.date}
            onChange={(e) => onChange({ ...value, date: e.target.value })}
            data-testid={`${idPrefix}-date`}
            className={input}
          />
        </label>
        <label className="flex flex-col gap-1 text-base font-medium text-gray-800" htmlFor={`${idPrefix}-time`}>
          {t("pricingManager.schedule.time", "Time")}
          <input
            id={`${idPrefix}-time`}
            type="time"
            value={value.time}
            onChange={(e) => onChange({ ...value, time: e.target.value })}
            data-testid={`${idPrefix}-time`}
            className={input}
          />
        </label>
        <p className="min-h-[44px] py-2 text-base text-gray-800" data-testid={`${idPrefix}-zone`}>
          {t("pricingManager.schedule.zone", "Lab time: {{zone}}", { zone: timeZoneLabel(timeZone) })}
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-base text-[#CF0202]" data-testid={`${idPrefix}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  )
}
