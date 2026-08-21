/**
 * @file jsdom carries the `dialog` element and none of its modal behaviour, which is the
 * browser's. Standing in for it takes more than an empty function: it is the `open` attribute
 * that decides whether anything inside a dialog counts as on the page at all, so a stub that
 * never sets one hides the whole dialog from every query a test makes.
 */

/** Gives every dialog in jsdom just enough of a browser to open and close. */
export function standInForTheBrowsersModalDialogs(): void {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }

  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return

    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
}

/** Puts them back the way jsdom had them, which is without either of them at all. */
export function stopStandingInForThem(): void {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
}
