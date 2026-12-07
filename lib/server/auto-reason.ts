/** Short Russian explanation of why auto strength stopped below the preset's maximum. */
export function autoReason(reason: string): string {
  switch (reason) {
    case "darkening":
      return "чтобы не затемнить"
    case "brightening":
      return "чтобы не высветлить"
    case "color":
      return "чтобы не увести цвет"
    case "shadows":
      return "чтобы не провалить тени"
    case "highlights":
      return "чтобы не выбить света"
    default:
      return ""
  }
}
