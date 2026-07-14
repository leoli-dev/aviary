export async function deleteVoice({ api, refreshVoices, closeDialog, toast, voice }) {
  try {
    await api.del(`/api/voices/${voice.id}`);
    await refreshVoices();
    closeDialog();
    toast({ kind: "success", voice });
    return true;
  } catch (error) {
    toast({ kind: "error", error });
    return false;
  }
}
