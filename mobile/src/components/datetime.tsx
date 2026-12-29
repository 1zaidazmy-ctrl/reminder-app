import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker'
import { useState } from 'react'
import { Platform } from 'react-native'

/**
 * One API for both platforms.
 *
 * Android's picker is a native dialog driven imperatively; iOS renders inline.
 * `usePicker` hides that split so screens just call `open(...)`.
 */
export function usePicker() {
  const [pending, setPending] = useState<{
    mode: 'date' | 'time'
    value: Date
    minimumDate?: Date
    onPick: (date: Date) => void
  } | null>(null)

  function open(config: {
    mode: 'date' | 'time'
    value: Date
    minimumDate?: Date
    onPick: (date: Date) => void
  }) {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: config.value,
        mode: config.mode,
        is24Hour: false,
        minimumDate: config.minimumDate,
        onChange: (event: DateTimePickerEvent, date?: Date) => {
          if (event.type === 'set' && date) config.onPick(date)
        },
      })
      return
    }
    setPending(config)
  }

  const element = pending ? (
    <DateTimePicker
      value={pending.value}
      mode={pending.mode}
      display="spinner"
      minimumDate={pending.minimumDate}
      themeVariant="dark"
      onChange={(event: DateTimePickerEvent, date?: Date) => {
        setPending(null)
        if (event.type === 'set' && date) pending.onPick(date)
      }}
    />
  ) : null

  return { open, element }
}
