<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { Tabletop, createTabletop } from '@pincast/placecard-kit/vue'
import { config, murals, sendFound, source } from './tabletop.js'

const tabletop = createTabletop(config)
const note = computed(() => {
  if (tabletop.error.value) return tabletop.error.value.message || String(tabletop.error.value)
  if (source.value === 'sample') return 'Sample cards. Add a key to go live.'
  if (source.value === 'live') return 'Live from the Pincast API.'
  return 'Loading the cards.'
})

const picked = ref('')
const code = ref('')
const busy = ref(false)
const result = ref(null)
const codeInput = ref(null)

async function submit(mural = picked.value, given = code.value) {
  if (busy.value) return
  busy.value = true
  result.value = { ok: null, text: 'Checking the code.' }
  const answer = await sendFound(mural, given)
  busy.value = false
  result.value = answer
  if (!answer.ok) return
  code.value = ''
  if (answer.recorded) await tabletop.load()
}

// A plaque's QR code opens /found/<mural>?code=<code>. The page sends that pair to the server, which runs
// the same check as the typed code, then takes the code out of the address bar.
onMounted(async () => {
  const m = /^\/found\/([^/]+)\/?$/.exec(location.pathname)
  if (!m) return
  let mural = ''
  try { mural = decodeURIComponent(m[1]) } catch { /* an id this app never made: the server says so */ }
  const given = new URLSearchParams(location.search).get('code') || ''
  history.replaceState(null, '', '/')
  picked.value = mural
  if (given) await submit(mural, given)
  else {
    await nextTick()
    codeInput.value?.focus()
  }
})
</script>

<template>
  <p class="mural-note" :class="{ 'is-error': tabletop.error.value }" role="status">{{ note }}</p>
  <section class="mural-panel" aria-labelledby="mural-panel-h">
    <h1 id="mural-panel-h" class="mural-panel-h">Found a mural?</h1>
    <p class="mural-panel-p">Type the code from the plaque beside it, or scan the plaque's QR code.</p>
    <form class="mural-form" novalidate @submit.prevent="submit()">
      <label class="mural-field mural-pick">
        <span>Mural</span>
        <select v-model="picked">
          <option value="" disabled>Pick the mural</option>
          <option v-for="m in murals" :key="m.id" :value="m.id">{{ m.title }}{{ m.held ? ' (collected)' : '' }}</option>
        </select>
      </label>
      <label class="mural-field mural-code">
        <span>Code on the plaque</span>
        <input
          ref="codeInput"
          v-model="code"
          type="text"
          maxlength="16"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          enterkeyhint="send"
          placeholder="6 letters and digits"
        >
      </label>
      <button class="mural-send" type="submit" :disabled="busy">Collect</button>
    </form>
    <p v-if="result" class="mural-result" :class="{ 'is-ok': result.ok === true, 'is-error': result.ok === false }" role="status" aria-live="polite">{{ result.text }}</p>
  </section>
  <Tabletop :tabletop="tabletop" />
</template>
