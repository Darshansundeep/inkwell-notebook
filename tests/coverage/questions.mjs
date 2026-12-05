// The question bank: what learners of different ages really ask, across subjects. `scene` is the
// textbook scene that should be used (null = no scene; the lesson uses a textbook picture, a chart, a
// timeline, a table or the AI's own drawing instead).
export const QUESTIONS = [
  // earth and space
  ['How does a volcano erupt?', 'volcano'], ['What is lava and where does it come from?', 'volcano'], ['Why do volcanoes form near plate boundaries?', 'volcano'],
  ['What are the layers of the Earth?', 'layers'], ['Explain the layers of the atmosphere', 'layers'], ['What are soil horizons?', 'layers'],
  ['Explain the water cycle', 'water_cycle'], ['How is rain formed?', 'water_cycle'], ['What is evaporation and condensation in the water cycle?', 'water_cycle'],
  ['Name the planets of the solar system in order', 'solar_system'], ['Why is Jupiter called a gas giant?', 'solar_system'], ['What is the asteroid belt?', 'solar_system'],
  ['Why do we have day and night?', null], ['What causes the seasons?', null], ['What are the phases of the moon?', null], ['How do earthquakes happen?', null],
  // physics
  ['How does an electric circuit work?', 'circuit'], ['What is the difference between series and parallel circuits?', 'circuit'], ['Why does a bulb light up when the switch is closed?', 'circuit'],
  ['How do you measure current with an ammeter?', 'circuit'], ['What does a resistor do in a circuit?', 'circuit'],
  ['What is the law of reflection?', 'light'], ['Why does a straw look bent in water? (refraction)', 'light'], ['How does a convex lens focus light?', 'light'], ['How does a prism make a rainbow?', 'light'],
  ['How does a lever make work easier?', 'forces'], ['How does a pulley help lift heavy things?', 'forces'], ['What forces act on a box on a ramp?', 'forces'], ['What is friction?', 'forces'],
  ['How does car suspension work?', null], ['How does a bicycle gear work?', null], ['What is sound and how does it travel?', null], ['How does a magnet work?', null],
  ['What is the speed of light?', null], ['How does a hydroelectric dam make electricity?', null],
  // chemistry
  ['How do you separate sand from water? (filtration)', 'lab'], ['Explain distillation of salt water', 'lab'], ['How do you get salt crystals by evaporation?', 'lab'],
  ['What happens in electrolysis of water?', 'lab'], ['How do you safely heat a liquid in the lab?', 'lab'],
  ['What is an atom made of?', null], ['What are the states of matter?', null], ['What is the periodic table?', null], ['What is the difference between acids and bases?', null],
  ['Balance this equation: H2 + O2 -> H2O', null],
  // biology
  ['What are the parts of a plant?', 'plant'], ['What are the parts of a flower?', 'plant'], ['How do roots absorb water?', 'plant'],
  ['Explain the structure of an animal cell', 'cell'], ['What is the difference between a plant cell and an animal cell?', 'cell'], ['What does the mitochondria do?', 'cell'], ['What does a bacterial cell look like?', 'cell'],
  ['How does the human heart pump blood?', 'heart'], ['What are the four chambers of the heart?', 'heart'], ['How does blood flow through the heart?', 'heart'],
  ['What is a food chain?', 'food_chain'], ['Explain producers and consumers', 'food_chain'], ['What happens to energy in a food chain?', 'food_chain'],
  ['How does photosynthesis work?', null], ['How do we breathe?', null], ['How does digestion work?', null], ['How does the eye see?', null], ['What is DNA?', null],
  ['What are the layers of the skin?', 'layers'], ['How do vaccines work?', null], ['What is the life cycle of a butterfly?', null],
  // maths
  ['What is 3/4 + 1/8?', null], ['Explain fractions with a pizza', null], ['How do you find the area of a triangle?', null], ['What is Pythagoras theorem?', null],
  ['How do you solve 2x + 5 = 13?', null], ['What is a prime number?', null], ['How do you calculate the mean, median and mode?', null], ['What are angles in a triangle?', null],
  ['Explain place value', null], ['What is 7 times 8?', null], ['How do you read a bar graph?', null], ['What is a percentage?', null],
  // history, geography, civics
  ['Who was Ashoka the Great?', null], ['What caused World War 1?', null], ['Explain the timeline of the Mughal empire', null], ['What was the Industrial Revolution?', null],
  ['What are the continents and oceans?', null], ['Why do rivers form deltas?', null], ['What is climate change?', null], ['How does democracy work?', null],
  ['What is the Indian Constitution?', null], ['Why did the Roman Empire fall?', null],
  // language and arts
  ['What is a noun?', null], ['Explain the past tense', null], ['How do I write a good story opening?', null], ['What is a metaphor?', null],
  ['Write a poem about rain', null], ['How do I draw a cat?', null], ['What are primary colours?', null], ['Explain the parts of a letter', null],
  // computers and everyday
  ['How does the internet work?', null], ['What is an algorithm?', null], ['How do I charge my phone faster?', null], ['How does a fridge keep food cold?', null],
  ['Kya aap mujhe paani ka chakra samjha sakte hain? (water cycle)', 'water_cycle'], ['पौधे के भाग क्या हैं? (parts of a plant)', 'plant'],
];
