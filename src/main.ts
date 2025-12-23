/**
 * Inside this file you will use the classes and functions from rx.js
 * to add visuals to the svg element in index.html, animate them, and make them interactive.
 *
 * Study and complete the tasks in observable exercises first to get ideas.
 *
 * Course Notes showing Asteroids in FRP: https://tgdwyer.github.io/asteroids/
 *
 * You will be marked on your functional programming style
 * as well as the functionality that you implement.
 *
 * Document your code!
 */

// Import the CSS file
import "./style.css";

// Import RxJS functions
import {
    Observable,
    catchError,
    filter,
    fromEvent,
    interval,
    map,
    merge,
    scan,
    switchMap,
    startWith,
    take,
} from "rxjs";
import { fromFetch } from "rxjs/fetch";

/** Constants 
 * Fixed values that you might want to change later
 * but definitely don't want to type out every time.
*/

// Screen dimensions
const Viewport = {
    CANVAS_WIDTH: 600,
    CANVAS_HEIGHT: 400,
} as const;

// Bird dimensions, size settings
const Birb = {
    WIDTH: 42,
    HEIGHT: 30,
    ENLARGED_WIDTH: 60,
    ENLARGED_HEIGHT: 45,
} as const;

// Game constants, control the game feel
const Constants = {
    PIPE_WIDTH: 50, // Width of each pipe
    TICK_RATE_MS: 20, // Rate at which the game updates
    GRAVITY: 0.8, // Gravity pulling the bird down
    JUMP_STRENGTH: -9, // Upward velocity when the bird jumps
    PIPE_SPEED: 3, //Speed at which pipes move across the screen
    INITIAL_LIVES: 3, 
    MAX_BOUNCE_VELOCITY: 11,// Fastest the bird can bounce after hitting something
    MIN_BOUNCE_VELOCITY: 9,// Slowest the bird can bounce after hitting something
    SEED: 12345,// Seed for random number generation
    POWERUP_WIDTH: 40, //Width of heart power-ups
    POWERUP_HEIGHT: 40, //Height of heart power-ups
    POWERUP_SPEED: 3, // Speed at which power-ups move across the screen
    POWERUP_SPAWN_CHANCE: 0.15, // Chance of spawning a power-up when a pipe is created
    POWERUP_LIVES_BONUS: 5, // Lives gained from collecting a power-up
    POWERDOWN_WIDTH: 40, //Width of power-downs
    POWERDOWN_HEIGHT: 40, //Height of power-downs
    POWERDOWN_SPEED: 3, // Speed at which power-downs move across the screen
    POWERDOWN_SPAWN_CHANCE: 0.002, // Chance of spawning a power-down each tick
    POWERDOWN_EFFECT_DURATION: 5000, // Duration of power-down effect in milliseconds
} as const;

// User input

type Key = "Space";

/**
 * Blueprints for data structures
 */

// Retrieving pipe data from CSV file
type PipeCSVData = Readonly<{
    gap_y: number;
    gap_height: number;
    time: number;
}>;

// Pipes on screen
type Pipe = Readonly<{
    id: number;
    x: number;
    gapY: number;
    gapHeight: number;
    passed: boolean;
}>;

// A heart power-up that gives extra lives
type PowerUp = Readonly<{
    id: number;
    x: number;
    y: number;
    type: "extraLife";
    livesBonus: number;
}>;

// A power-down that enlarges the bird
type PowerDown = Readonly<{
    id: number;
    x: number;
    y: number;
    type: "enlargeBird";
}>;

// State processing

type State = Readonly<{
    gameEnd: boolean; //Checks if the game is over
    birbY: number; //Bird's vertical position
    birbVelY: number; //Bird's vertical velocity
    pipes: Pipe[];// Array of all pipes currently on screen
    score: number; //Player's score
    lives: number; //Player's remaining lives
    csvData: readonly PipeCSVData[];// All pipe data from CSV
    gameTime: number; //Duration of the game in seconds
    randomSeed: number; // Seed for random number generation
    nextPipeId: number; // ID to assign to the next pipe
    nextPowerUpId: number; // ID to assign to the next power-up
    nextPowerDownId: number; // ID to assign to the next power-down
    powerUps: PowerUp[]; // Array of all power-ups currently on screen
    powerDowns: PowerDown[]; // Array of all power-downs currently on screen
    isEnlarged: boolean; // Whether the bird is currently enlarged
    enlargedUntil: number; // Time until which the bird remains enlarged
}>;

/**
 * Creates a seeded random number generator.
 * @param seed Initial seed value
 * @returns random number generator function that returns a number between 0 and 1
 */
const createSeededRandom = (seed: number): (() => number) => {
    let current = seed;
    return (): number => {
        current = (current * 9301 + 49297) % 233280;
        return current / 233280;
    };
};

/**
 * Calculates the next position in the random sequence.
 * @param seed Current seed value
 * @returns Next position in the random sequence
 */
const advanceRandomSeed = (seed: number): number => {
    return (seed * 9301 + 49297) % 233280;
};

/**
 * Calculates the bounce velocity when the bird hits a pipe or screen edge.
 * @param seed - Random seed value
 * @param isUpward - Should the bird bounce up (true) or down (false)?
 * @returns Bounce velocity (negative = up, positive = down)
 */
const calculateBounceVelocity = (seed: number, isUpward: boolean): number => {
    const random = createSeededRandom(seed)(); // Get a random number

    // Pick a bounce speed between MIN_BOUNCE_VELOCITY and MAX_BOUNCE_VELOCITY
    const velocity =
        Constants.MIN_BOUNCE_VELOCITY +
        random *
            (Constants.MAX_BOUNCE_VELOCITY - Constants.MIN_BOUNCE_VELOCITY);

    // Return negative velocity for upward bounce, positive for downward
    return isUpward ? -velocity : velocity;
};

/**
 * Maybe spawns a power-up when a new pipe is created.
 * @param state Current game state
 * @param pipe The pipe that might get a power-up
 * @returns Game state with a new power-up if spawned
 */
const spawnPowerUp = (state: State, pipe: Pipe): State => {
    const random = createSeededRandom(state.randomSeed)();
    const newSeed = advanceRandomSeed(state.randomSeed);

    if (random < Constants.POWERUP_SPAWN_CHANCE) {

        // Spawn power-up in the gap of the pipe
        const powerUpY = pipe.gapY; // Center in the gap

        // Randomly decide if this power-up gives 5 or 10 lives (70% chance for 5, 30% chance for 10)
        const bonusRandom = createSeededRandom(newSeed)();
        const livesBonus = bonusRandom < 0.7 ? 5 : 10;

        // Create the new power-up object
        const newPowerUp: PowerUp = {
            id: state.nextPowerUpId,
            x: pipe.x + Constants.PIPE_WIDTH / 2 - Constants.POWERUP_WIDTH / 2, // Center in pipe
            y: powerUpY,
            type: "extraLife",
            livesBonus: livesBonus,
        };

        return {
            ...state,
            powerUps: [...state.powerUps, newPowerUp],
            nextPowerUpId: state.nextPowerUpId + 1,
            randomSeed: advanceRandomSeed(newSeed),
        };
    }

    return {
        ...state,
        randomSeed: newSeed,
    };
};

/**
 * Maybe spawns a power-down each tick.
 * @param state Current game state
 * @returns New game state with a power-down possibly spawned
 */
const spawnPowerDown = (state: State): State => {
    //Get a random number and move to the next random position
    const random = createSeededRandom(state.randomSeed)();
    const newSeed = advanceRandomSeed(state.randomSeed);

    // Only 0.2% chance to spawn a power-down each frame
    if (random < Constants.POWERDOWN_SPAWN_CHANCE) {
        // Spawn power-down at random Y position within playable area
        const yRandom = createSeededRandom(newSeed)();
        const minY = Constants.POWERDOWN_HEIGHT / 2; // Don't go above screen
        const maxY = Viewport.CANVAS_HEIGHT - Constants.POWERDOWN_HEIGHT / 2; // Don't go below screen
        const powerDownY = minY + yRandom * (maxY - minY); // Scale to screen height

        // Create the new power-down object
        const newPowerDown: PowerDown = {
            id: state.nextPowerDownId,
            x: Viewport.CANVAS_WIDTH, // Start from right side of screen
            y: powerDownY,
            type: "enlargeBird",
        };

        return {
            ...state,
            powerDowns: [...state.powerDowns, newPowerDown],
            nextPowerDownId: state.nextPowerDownId + 1,
            randomSeed: advanceRandomSeed(newSeed),
        };
    }
    return {
        ...state,
        randomSeed: newSeed,
    };
};

/**
 * Checks if the bird is touching a heart power-up.
 * @param birdLeft - Bird's left X position
 * @param birdRight - Bird's right X position
 * @param birdTop - Bird's top Y position
 * @param birdBottom - Bird's bottom Y position
 * @param powerUp - The power-up to check for collision
 * @returns - True if the bird collides with the power-up
 */
const checkPowerUpCollision = (
    birdLeft: number,
    birdRight: number,
    birdTop: number,
    birdBottom: number,
    powerUp: PowerUp,
): boolean => {
    // Calculate the boundaries of the power-up
    const powerUpLeft = powerUp.x; 
    const powerUpRight = powerUp.x + Constants.POWERUP_WIDTH;
    const powerUpTop = powerUp.y - Constants.POWERUP_HEIGHT / 2;
    const powerUpBottom = powerUp.y + Constants.POWERUP_HEIGHT / 2;

    //Two rectangles overlap if they overlap in BOTH horizontal AND vertical directions
    return (
        birdRight > powerUpLeft &&
        birdLeft < powerUpRight &&
        birdBottom > powerUpTop &&
        birdTop < powerUpBottom
    );
};

/**
 * Checks if the bird is touching a power - down.
 * @param birdLeft - Bird's left X position
 * @param birdRight - Bird's right X position
 * @param birdTop - Bird's top Y position
 * @param birdBottom - Bir
 * @param powerDown 
 * @returns 
 */
const checkPowerDownCollision = (
    birdLeft: number,
    birdRight: number,
    birdTop: number,
    birdBottom: number,
    powerDown: PowerDown,
): boolean => {
    const powerDownLeft = powerDown.x;
    const powerDownRight = powerDown.x + Constants.POWERDOWN_WIDTH;
    const powerDownTop = powerDown.y - Constants.POWERDOWN_HEIGHT / 2;
    const powerDownBottom = powerDown.y + Constants.POWERDOWN_HEIGHT / 2;
    return (
        birdRight > powerDownLeft &&
        birdLeft < powerDownRight &&
        birdBottom > powerDownTop &&
        birdTop < powerDownBottom
    );
};

const getBirdDimensions = (
    isEnlarged: boolean,
): { width: number; height: number } => {
    if (isEnlarged) {
        // Use enlarged dimensions
        return { width: Birb.ENLARGED_WIDTH, height: Birb.ENLARGED_HEIGHT };
    } else {
        // Use normal dimensions
        return { width: Birb.WIDTH, height: Birb.HEIGHT };
    }
};

const parseCSV = (csvContent: string): readonly PipeCSVData[] => {
    const lines = csvContent.trim().split("\n");
    const dataLines = lines.slice(1); // Skip header

    return dataLines.map(line => {
        const [gap_y, gap_height, time] = line.split(",").map(Number);
        return { gap_y, gap_height, time };
    });
};

const initialState = (csvContent: string): State => ({
    gameEnd: false,
    birbY: Viewport.CANVAS_HEIGHT / 2,
    birbVelY: 0,
    pipes: [],
    powerUps: [],
    powerDowns: [],
    score: 0,
    lives: Constants.INITIAL_LIVES,
    csvData: parseCSV(csvContent),
    gameTime: 0,
    randomSeed: Constants.SEED,
    nextPipeId: 0,
    nextPowerUpId: 0,
    nextPowerDownId: 0,
    isEnlarged: false,
    enlargedUntil: 0,
});

/**
 * Keeps bird position within screen boundaries.
 * Pure function that clamps bird position to stay on screen.
 *
 * @param birdY Current bird Y position
 * @returns Y position clamped within screen bounds
 */
const keepBirdOnScreen = (birdY: number, isEnlarged: boolean): number => {
    const birdDimensions = getBirdDimensions(isEnlarged);
    const birdHalfHeight = birdDimensions.height / 2;
    const minY = birdHalfHeight; // Don't go above screen
    const maxY = Viewport.CANVAS_HEIGHT - birdHalfHeight; // Don't go below screen

    // Clamp bird position between min and max
    if (birdY < minY) return minY;
    if (birdY > maxY) return maxY;
    return birdY;
};

const checkPipeCollision = (
    birdLeft: number,
    birdRight: number,
    birdTop: number,
    birdBottom: number,
    pipe: Pipe,
): boolean => {
    const pipeLeft = pipe.x;
    const pipeRight = pipe.x + Constants.PIPE_WIDTH;
    const gapTop = pipe.gapY - pipe.gapHeight / 2;
    const gapBottom = pipe.gapY + pipe.gapHeight / 2;
    // First, check if bird is horizontally aligned with pipe
    const birdNearPipe = birdRight > pipeLeft && birdLeft < pipeRight;

    if (!birdNearPipe) {
        return false; // Bird is far from pipe, no collision possible
    }
    const inGap = birdTop >= gapTop && birdBottom <= gapBottom;

    return !inGap;
};

const spawnNewPipes = (state: State): State => {
    if (state.nextPipeId >= state.csvData.length) {
        return state;
    }

    const nextPipeData = state.csvData[state.nextPipeId];

    // Check if it's time to spawn the next pipe
    if (nextPipeData.time <= state.gameTime) {
        const newPipe: Pipe = {
            id: state.nextPipeId,
            x: Viewport.CANVAS_WIDTH,
            gapY: nextPipeData.gap_y * Viewport.CANVAS_HEIGHT,
            gapHeight: nextPipeData.gap_height * Viewport.CANVAS_HEIGHT,
            passed: false,
        };

        const stateWithPipe = {
            ...state,
            pipes: [...state.pipes, newPipe],
            nextPipeId: state.nextPipeId + 1,
        };
        return spawnPowerUp(stateWithPipe, newPipe);
    }

    return state;
};

/**
 * Updates the state by proceeding with one time step.
 *
 * @param s Current state
 * @returns Updated state
 */
const tick = (s: State): State => {
    if (s.gameEnd) return s;

    const newGameTime = s.gameTime + Constants.TICK_RATE_MS / 1000;
    const newVelY = s.birbVelY + Constants.GRAVITY;
    const newBirbY = s.birbY + newVelY;

    const currentlyEnlarged = s.isEnlarged && newGameTime < s.enlargedUntil;

    const clampedBirbY = keepBirdOnScreen(newBirbY, currentlyEnlarged);

    const updatedPipes = s.pipes
        .map(pipe => ({ ...pipe, x: pipe.x - Constants.PIPE_SPEED }))
        .filter(pipe => pipe.x > -Constants.PIPE_WIDTH);

    const updatedPowerUps = s.powerUps
        .map(powerUp => ({
            ...powerUp,
            x: powerUp.x - Constants.POWERUP_SPEED,
        }))
        .filter(powerUp => powerUp.x > -Constants.POWERUP_WIDTH);

    const updatedPowerDowns = s.powerDowns
        .map(powerDown => ({
            ...powerDown,
            x: powerDown.x - Constants.POWERDOWN_SPEED,
        }))
        .filter(powerDown => powerDown.x > -Constants.POWERDOWN_WIDTH);

    const stateWithNewPipes = spawnNewPipes({
        ...s,
        gameTime: newGameTime,
        pipes: updatedPipes,
        powerUps: updatedPowerUps,
        powerDowns: updatedPowerDowns,
        isEnlarged: currentlyEnlarged,
    });

    const stateWithPowerDowns = spawnPowerDown(stateWithNewPipes);

    // Check for collisions
    const birdDimensions = getBirdDimensions(stateWithPowerDowns.isEnlarged);
    const birdLeft = Viewport.CANVAS_WIDTH * 0.3 - birdDimensions.width / 2;
    const birdRight = Viewport.CANVAS_WIDTH * 0.3 + birdDimensions.width / 2;
    const birdTop = clampedBirbY - birdDimensions.height / 2;
    const birdBottom = clampedBirbY + birdDimensions.height / 2;

    const collidingPowerUp = stateWithPowerDowns.powerUps.find(powerUp =>
        checkPowerUpCollision(
            birdLeft,
            birdRight,
            birdTop,
            birdBottom,
            powerUp,
        ),
    );

    const collidingPowerDown = stateWithPowerDowns.powerDowns.find(powerDown =>
        checkPowerDownCollision(
            birdLeft,
            birdRight,
            birdTop,
            birdBottom,
            powerDown,
        ),
    );

    const { newLives, remainingPowerUps } = collidingPowerUp
        ? {
              newLives: stateWithPowerDowns.lives + collidingPowerUp.livesBonus,
              remainingPowerUps: stateWithPowerDowns.powerUps.filter(
                  powerUp => powerUp.id !== collidingPowerUp.id,
              ),
          }
        : {
              newLives: stateWithPowerDowns.lives,
              remainingPowerUps: stateWithPowerDowns.powerUps,
          };

    const { enlargedState, remainingPowerDowns } = collidingPowerDown
        ? {
              enlargedState: {
                  isEnlarged: true,
                  enlargedUntil:
                      newGameTime + Constants.POWERDOWN_EFFECT_DURATION / 1000,
              },
              remainingPowerDowns: stateWithPowerDowns.powerDowns.filter(
                  powerDown => powerDown.id !== collidingPowerDown.id,
              ),
          }
        : {
              enlargedState: {
                  isEnlarged: stateWithPowerDowns.isEnlarged,
                  enlargedUntil: stateWithPowerDowns.enlargedUntil,
              },
              remainingPowerDowns: stateWithPowerDowns.powerDowns,
          };

    const hitScreen = birdTop <= 0 || birdBottom >= Viewport.CANVAS_HEIGHT;

    const collidingPipe = stateWithPowerDowns.pipes.find(pipe =>
        checkPipeCollision(birdLeft, birdRight, birdTop, birdBottom, pipe),
    );

    if (hitScreen || collidingPipe) {
        // Determine bounce direction
        const hitTopOfScreen = hitScreen && birdTop <= 0;

        // Check pipe collision second
        const hitTopOfPipe =
            collidingPipe &&
            birdTop < collidingPipe.gapY - collidingPipe.gapHeight / 2;

        // Combine the conditions
        const isUpwardBounce = hitTopOfScreen || hitTopOfPipe;

        const bounceVelocity = calculateBounceVelocity(
            s.randomSeed,
            !isUpwardBounce,
        );
        const newSeed = advanceRandomSeed(s.randomSeed);

        return {
            ...stateWithNewPipes,
            birbY: clampedBirbY,
            birbVelY: bounceVelocity,
            lives: newLives - 1,
            randomSeed: newSeed,
            gameEnd: newLives - 1 <= 0,
            powerUps: remainingPowerUps,
            powerDowns: remainingPowerDowns,
            isEnlarged: enlargedState.isEnlarged,
            enlargedUntil: enlargedState.enlargedUntil,
        };
    }
    const birdX = Viewport.CANVAS_WIDTH * 0.3;
    const updatedPipesWithScore = stateWithPowerDowns.pipes.map(pipe => {
        const birdPassedPipe = pipe.x + Constants.PIPE_WIDTH < birdX;
        const pipeNotYetPassed = !pipe.passed;

        if (birdPassedPipe && pipeNotYetPassed) {
            return { ...pipe, passed: true };
        }
        return pipe;
    });

    const oldPassedCount = stateWithPowerDowns.pipes.filter(
        pipe => pipe.passed,
    ).length;
    const newPassedCount = updatedPipesWithScore.filter(
        pipe => pipe.passed,
    ).length;
    const newlyPassedPipes = newPassedCount - oldPassedCount;

    const noMorePipesToSpawn =
        stateWithPowerDowns.nextPipeId >= s.csvData.length;
    const noPipesOnScreen = updatedPipesWithScore.length === 0;
    const allPipesCompleted = noMorePipesToSpawn && noPipesOnScreen;

    return {
        ...stateWithPowerDowns,
        birbY: clampedBirbY,
        birbVelY: newVelY,
        pipes: updatedPipesWithScore,
        powerUps: remainingPowerUps,
        score: stateWithPowerDowns.score + newlyPassedPipes,
        gameEnd: allPipesCompleted,
        lives: newLives,
        powerDowns: remainingPowerDowns,
        isEnlarged: enlargedState.isEnlarged,
        enlargedUntil: enlargedState.enlargedUntil,
    };
};

// Rendering (side effects)

/**
 * Brings an SVG element to the foreground.
 * @param elem SVG element to bring to the foreground
 */
const bringToForeground = (elem: SVGElement): void => {
    elem.parentNode?.appendChild(elem);
};

/**
 * Displays a SVG element on the canvas. Brings to foreground.
 * @param elem SVG element to display
 */
const show = (elem: SVGElement): void => {
    elem.setAttribute("visibility", "visible");
    bringToForeground(elem);
};

/**
 * Hides a SVG element on the canvas.
 * @param elem SVG element to hide
 */
const hide = (elem: SVGElement): void => {
    elem.setAttribute("visibility", "hidden");
};

/**
 * Creates an SVG element with the given properties.
 *
 * See https://developer.mozilla.org/en-US/docs/Web/SVG/Element for valid
 * element names and properties.
 *
 * @param namespace Namespace of the SVG element
 * @param name SVGElement name
 * @param props Properties to set on the SVG element
 * @returns SVG element
 */
const createSvgElement = (
    namespace: string | null,
    name: string,
    props: Record<string, string> = {},
): SVGElement => {
    const elem = document.createElementNS(namespace, name) as SVGElement;
    Object.entries(props).forEach(([k, v]) => elem.setAttribute(k, v));
    return elem;
};

const render = (): ((s: State) => void) => {
    // Canvas elements
    const gameOver = document.querySelector("#gameOver") as SVGElement;
    const container = document.querySelector("#main") as HTMLElement;

    // Text fields
    const livesText = document.querySelector("#livesText") as HTMLElement;
    const scoreText = document.querySelector("#scoreText") as HTMLElement;

    const svg = document.querySelector("#svgCanvas") as SVGSVGElement;

    svg.setAttribute(
        "viewBox",
        `0 0 ${Viewport.CANVAS_WIDTH} ${Viewport.CANVAS_HEIGHT}`,
    );

    const birdImg = createSvgElement(svg.namespaceURI, "image", {
        href: "assets/birb.png",
        x: `${Viewport.CANVAS_WIDTH * 0.3 - Birb.WIDTH / 2}`,
        y: `${Viewport.CANVAS_HEIGHT / 2 - Birb.HEIGHT / 2}`,
        width: `${Birb.WIDTH}`,
        height: `${Birb.HEIGHT}`,
    });

    // Add birb to the main grid canvas
    svg.appendChild(birdImg);

    /**
     * Renders the current state to the canvas.
     *
     * In MVC terms, this updates the View using the Model.
     *
     * @param s Current state
     */
    return (s: State) => {
        const birdDimensions = getBirdDimensions(s.isEnlarged);
        birdImg.setAttribute("y", `${s.birbY - birdDimensions.height / 2}`);
        birdImg.setAttribute(
            "x",
            `${Viewport.CANVAS_WIDTH * 0.3 - birdDimensions.width / 2}`,
        );
        birdImg.setAttribute("width", `${birdDimensions.width}`);
        birdImg.setAttribute("height", `${birdDimensions.height}`);

        const existingPipes = svg.querySelectorAll('rect[data-pipe="true"]');
        for (let i = 0; i < existingPipes.length; i++) {
            svg.removeChild(existingPipes[i]);
        }

        const existingPowerUps = svg.querySelectorAll(
            'image[data-powerup="true"]',
        );
        for (let i = 0; i < existingPowerUps.length; i++) {
            svg.removeChild(existingPowerUps[i]);
        }
        const existingPowerDowns = svg.querySelectorAll(
            'image[data-powerdown="true"]',
        );
        for (let i = 0; i < existingPowerDowns.length; i++) {
            svg.removeChild(existingPowerDowns[i]);
        }

        for (let i = 0; i < s.pipes.length; i++) {
            const pipe = s.pipes[i];

            const gapTop = pipe.gapY - pipe.gapHeight / 2;
            const gapBottom = pipe.gapY + pipe.gapHeight / 2;

            // Top pipe
            const topPipe = createSvgElement(svg.namespaceURI, "rect", {
                x: `${pipe.x}`,
                y: `0`,
                width: `${Constants.PIPE_WIDTH}`,
                height: `${gapTop}`,
                fill: "green",
                "data-pipe": "true",
            });

            // Bottom pipe
            const bottomPipe = createSvgElement(svg.namespaceURI, "rect", {
                x: `${pipe.x}`,
                y: `${gapBottom}`,
                width: `${Constants.PIPE_WIDTH}`,
                height: `${Viewport.CANVAS_HEIGHT - gapBottom}`,
                fill: "green",
                "data-pipe": "true",
            });

            svg.appendChild(topPipe);
            svg.appendChild(bottomPipe);
        }

        for (let i = 0; i < s.powerUps.length; i++) {
            const powerUp = s.powerUps[i];

            const powerUpImg = createSvgElement(svg.namespaceURI, "image", {
                href: "assets/png-transparent-red-heart-illustration-8-bit-color-pixel-art-text-rectangle-heart-thumbnail.png",
                x: `${powerUp.x}`,
                y: `${powerUp.y - Constants.POWERUP_HEIGHT / 2}`,
                width: `${Constants.POWERUP_WIDTH}`,
                height: `${Constants.POWERUP_HEIGHT}`,
                "data-powerup": "true",
            });

            svg.appendChild(powerUpImg);
        }

        for (let i = 0; i < s.powerDowns.length; i++) {
            const powerDown = s.powerDowns[i];
            const powerDownImg = createSvgElement(svg.namespaceURI, "image", {
                href: "assets/png-clipart-plus-and-minus-signs-addition-mathematics-plus-rectangle-plus-thumbnail.png",
                x: `${powerDown.x}`,
                y: `${powerDown.y - Constants.POWERDOWN_HEIGHT / 2}`,
                width: `${Constants.POWERDOWN_WIDTH}`,
                height: `${Constants.POWERDOWN_HEIGHT}`,
                "data-powerdown": "true",
            });
            svg.appendChild(powerDownImg);
        }

        // Update score display
        if (scoreText) {
            scoreText.textContent = `${s.score}`;
        }

        if (livesText) {
            livesText.textContent = `${s.lives}`;
        }

        // Show/hide game over screen
        if (s.gameEnd) {
            show(gameOver);
        } else {
            hide(gameOver);
        }
    };
};

export const state$ = (csvContents: string): Observable<State> => {
    const createInitialState = initialState(csvContents);

    const key$ = fromEvent<KeyboardEvent>(document, "keypress");
    const fromKey = (keyCode: Key) =>
        key$.pipe(filter(({ code }) => code === keyCode));

    const jump$: Observable<(s: State) => State> = fromKey("Space").pipe(
        filter(() => true), // Allow jumping even when not grounded (unlike jumping dot)
        map(() => (state: State): State => {
            if (state.gameEnd) return state; // Don't jump if game over
            return {
                ...state,
                birbVelY: Constants.JUMP_STRENGTH, // Give bird upward velocity
            };
        }),
    );

    const tick$: Observable<(s: State) => State> = interval(
        Constants.TICK_RATE_MS,
    ).pipe(
        map(() => tick), // Apply our tick function
    );

    // Merge jump and tick streams (same pattern as jumping dot)
    const gameState$ = merge(jump$, tick$).pipe(
        scan((state, reducer) => reducer(state), createInitialState),
    );

    // Add restart functionality (same as jumping dot)
    const restart$ = fromEvent<KeyboardEvent>(document, "keydown").pipe(
        filter(e => e.code === "KeyR"),
    );

    return restart$.pipe(
        startWith(null), // Start game immediately
        switchMap(() => gameState$),
    );
};

// The following simply runs your main function on window load.  Make sure to leave it in place.
// You should not need to change this, beware if you are.
if (typeof window !== "undefined") {
    const { protocol, hostname, port } = new URL(import.meta.url);
    const baseUrl = `${protocol}//${hostname}${port ? `:${port}` : ""}`;
    const csvUrl = `${baseUrl}/assets/map.csv`;

    // Get the file from URL
    const csv$ = fromFetch(csvUrl).pipe(
        switchMap(response => {
            if (response.ok) {
                return response.text();
            } else {
                throw new Error(`Fetch error: ${response.status}`);
            }
        }),
        catchError(err => {
            console.error("Error fetching the CSV file:", err);
            throw err;
        }),
    );

    // Observable: wait for first user click
    const click$ = fromEvent(document.body, "mousedown").pipe(take(1));

    csv$.pipe(
        switchMap(contents =>
            // On click - start the game
            click$.pipe(switchMap(() => state$(contents))),
        ),
    ).subscribe(render());
}
