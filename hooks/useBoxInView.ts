import { useCallback, useEffect, useRef, type ComponentRef, type RefObject } from 'react'
import { Platform, ScrollView, TextInput } from 'react-native'

type Page = ComponentRef<typeof ScrollView>

// Room left between the box and the keyboard when the page has to be moved.
const GAP = 12

const showBoxBeingTypedIn = (page: Page | null) => {
  const box = TextInput.State.currentlyFocusedInput()
  const view = page?.getNativeScrollRef()
  const content = page?.getInnerViewRef()
  if (!page || !box || !view || !content) return

  // This doesn't answer for a box that isn't on this page, such as one in a
  // pop-up on top of it, so the page then stays where it is.
  box.measureLayout(content, (_boxX, boxTop, _boxWidth, boxHeight) => {
    view.measureInWindow((_viewX, viewTop, _viewWidth, viewHeight) => {
      content.measureInWindow((_contentX, contentTop) => {
        const scrolled = viewTop - contentTop
        const needed = boxTop + boxHeight - viewHeight
        if (needed > scrolled + 1) page.scrollTo({ y: needed + GAP })
      })
    })
  })
}

/**
 * Keeps the box being typed in above the keyboard on Android. Give the answer to
 * the ScrollView as its `onLayout`.
 *
 * Android moves a page to that box by itself when the keyboard opens. But the
 * keyboard often grows a moment later, while the page is still moving, and the
 * box is then left behind it. So each time the page changes size, this looks
 * again: soon after, and once more in case the phone was slow. An iPhone's
 * ScrollView gets it right by itself (`automaticallyAdjustKeyboardInsets`).
 */
export const useBoxInView = (pageRef: RefObject<Page | null>) => {
  const looks = useRef<ReturnType<typeof setTimeout>[]>([])

  const stopLooking = useCallback(() => {
    looks.current.forEach(clearTimeout)
    looks.current = []
  }, [])

  useEffect(() => stopLooking, [stopLooking])

  return useCallback(() => {
    if (Platform.OS !== 'android') return
    stopLooking()
    looks.current = [150, 500].map((wait) => setTimeout(() => showBoxBeingTypedIn(pageRef.current), wait))
  }, [pageRef, stopLooking])
}
