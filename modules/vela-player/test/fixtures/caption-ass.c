#include <assert.h>
#include "CaptionAss.h"

int main(void) {
  assert(velaCaptionAssTopDialogue("Top style", "", 6, 0, "Roboto"));
  assert(velaCaptionAssTopDialogue("{\\an7\\i1\\t(0,100,\\bord2)}Top", "", 2, 0, "Roboto"));
  assert(velaCaptionAssTopDialogue("{\\an8\\an2}First alignment", "", 2, 0, "Roboto"));
  assert(!velaCaptionAssTopDialogue("{\\an2\\an8}First alignment", "", 6, 0, "Roboto"));
  const char *stationary[] = {
    "{\\an8\\pos(20,30)}Sign", "{\\move(2,3,4,5)}Sign", "{\\org(30,30)}Sign",
    "{\\p1}m 0 0 l 8 8", "{\\clip(0,0,20,20)}Sign", "{\\iclip(0,0,20,20)}Sign",
    "{\\t(0,100,\\clip(0,0,20,20))}Sign", "{\\rOther}Sign",
  };
  for (size_t i = 0; i < sizeof(stationary) / sizeof(*stationary); ++i) {
    assert(!velaCaptionAssTopDialogue(stationary[i], "", 6, 0, "Roboto"));
  }
  assert(!velaCaptionAssTopDialogue("Fixed", "Scroll down;10;50;5", 6, 0, "Roboto"));
  assert(!velaCaptionAssTopDialogue("Fixed", "", 6, 9, "Roboto"));
  return 0;
}
