const animations = {
  button: {
    failure: {
      keyframes: {
        light: [
          { backgroundColor: "hsl(0, 0%, 0%)" },
          { backgroundColor: "hsl(0, 100%, 25%)" },
        ],
        dark: [
          { backgroundColor: "hsl(0, 0%, 100%)" },
          { backgroundColor: "hsl(0, 100%, 75%)" },
        ],
      },
      options: {
        direction: "alternate",
        duration: 400,
        easing: "ease-out",
        iterations: 6,
      },
    },
    success: {
      keyframes: {
        light: [
          { backgroundColor: "hsl(0, 0%, 0%)" },
          { backgroundColor: "hsl(120, 100%, 25%)" },
        ],
        dark: [
          { backgroundColor: "hsl(0, 0%, 100%)" },
          { backgroundColor: "hsl(120, 100%, 75%)" },
        ],
      },
      options: {
        direction: "alternate",
        duration: 500,
        easing: "ease-out",
        iterations: 2,
      },
    },
  },
};

const prefersReducedMotion = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

const animateButton = async (button, animation, colorScheme = "light") => {
  button.disabled = true;
  button.style.setProperty("opacity", "1");
  const { keyframes, options } = animations.button[animation];
  const resultColor = keyframes[colorScheme].at(-1);
  await (
    prefersReducedMotion()
      ? button.animate([resultColor, resultColor], 2000)
      : button.animate(keyframes[colorScheme], options)
  ).finished;
  button.style.removeProperty("opacity");
  button.disabled = false;
};

export { animateButton, prefersReducedMotion };
