import type { InjectionKey, Ref } from 'vue'

// The existing approval prompt must remain actionable above an editor.
// Suspend the editor if a request arrives, without discarding the draft.
export const approvalModalActive: InjectionKey<Readonly<Ref<boolean>>> = Symbol('approval-modal-active')
