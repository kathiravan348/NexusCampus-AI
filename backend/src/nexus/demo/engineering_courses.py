"""Courses of the engineering college (NEX-902): usual subject names, no syllabus of a real university."""

from nexus.demo.college import Courses, Degree
from nexus.demo.question_texts import SCHOOL_QUESTIONS

_FIRST = (
    "Engineering Mathematics@MAT; Engineering Physics@PHY; Engineering Chemistry@CHE; Professional English@ENG; "
    "Problem Solving with Python@CSE; Engineering Graphics@MEC; Physics and Chemistry Laboratory@PHY!PHL,CHL; "
    "Python Laboratory@CSE!CL1,CL2,CL3,CL4,CL5"
)
_PROJECT = "Project work*"

DEGREES = (
    Degree("CSE", "B.E. Computer Science and Engineering", "B.E. CSE", 5, "CSE", (
        _FIRST,
        "Discrete Mathematics@MAT; Data Structures; Digital Principles@ECE; Object Oriented Programming; Database "
        "Systems; "
        "Operating Systems; Data Structures Laboratory!CL1,CL2,CL3; Database Laboratory!CL2,CL3,CL4",
        "Theory of Computation; Computer Networks; Compiler Design; Web Technology; Software Engineering; Cloud "
        "Computing?; "
        "Networks Laboratory!CL4,CL5,CL1; Web Laboratory!CL5,CL4,CL3",
        "Cryptography and Security; Distributed Systems; Human Computer Interaction; Machine Learning?; "
        f"Professional Ethics@MGT; Security Laboratory!CL5,CL1; {_PROJECT}"), 135_000),
    Degree("ITE", "B.Tech. Information Technology", "B.Tech. IT", 3, "CSE", (
        _FIRST,
        "Discrete Mathematics@MAT; Data Structures; Digital Principles@ECE; Java Programming; Database Systems; "
        "Computer Organisation; Data Structures Laboratory!CL1,CL2,CL3; Java Laboratory!CL3,CL4",
        "Computer Networks; Web Technology; Information Security; Mobile Computing; Software Engineering; Data "
        "Mining?; "
        "Mobile Laboratory!CL4,CL5; Web Laboratory!CL5,CL4,CL3",
        "Internet of Things; Big Data Analytics; Service Oriented Systems; User Interface Design?; "
        f"Professional Ethics@MGT; Analytics Laboratory!CL2,CL1; {_PROJECT}"), 125_000),
    Degree("ADS", "B.Tech. Artificial Intelligence and Data Science", "B.Tech. AI & DS", 2, "CSE", (
        _FIRST,
        "Probability and Statistics@MAT; Data Structures; Digital Principles@ECE; Foundations of Data Science; "
        "Database Systems; Artificial Intelligence; Data Structures Laboratory!CL1,CL2,CL3; Data Science "
        "Laboratory!CL3,CL2",
        "Machine Learning; Deep Learning; Computer Networks; Data Visualisation; Text Analytics; Computer Vision?; "
        "Machine Learning Laboratory!CL4,CL5; Vision Laboratory!CL5,CL4",
        "Reinforcement Learning; Ethics of AI; Big Data Analytics; Robotics?; "
        f"Professional Ethics@MGT; AI Laboratory!CL1,CL2; {_PROJECT}"), 140_000),
    Degree("ECE", "B.E. Electronics and Communication Engineering", "B.E. ECE", 4, "ECE", (
        _FIRST,
        "Transforms and Random Processes@MAT; Electronic Circuits; Signals and Systems; Digital Electronics; "
        "Electromagnetic Fields; Network Analysis; Circuits Laboratory!ECL,ECM; Digital Laboratory!ECM,ECL",
        "Analog Communication; Digital Signal Processing; Microprocessors; Control Systems@EEE; Transmission Lines; "
        "VLSI Design?; Signal Processing Laboratory!ECL,CL5; Microprocessor Laboratory!ECM",
        "Wireless Communication; Optical Communication; Embedded Systems; Antennas?; "
        f"Professional Ethics@MGT; Embedded Laboratory!ECM; {_PROJECT}"), 125_000),
    Degree("EEE", "B.E. Electrical and Electronics Engineering", "B.E. EEE", 2, "EEE", (
        _FIRST,
        "Partial Differential Equations@MAT; Electric Circuits; Electrical Machines; Measurements; Field Theory; "
        "Analog Electronics@ECE; Machines Laboratory!EEL; Circuits Laboratory@ECE!ECL",
        "Power Systems; Power Electronics; Control Systems; Microcontrollers@ECE; Transmission and Distribution; "
        "Renewable Energy?; Power Electronics Laboratory!EEL; Control Laboratory!EEL",
        "Protection and Switchgear; High Voltage Engineering; Electric Drives; Smart Grid?; "
        f"Professional Ethics@MGT; Power Systems Laboratory!EEL,CL5; {_PROJECT}"), 105_000),
    Degree("MEC", "B.E. Mechanical Engineering", "B.E. Mechanical", 3, "MEC", (
        _FIRST,
        "Partial Differential Equations@MAT; Engineering Thermodynamics; Fluid Mechanics; Manufacturing Technology; "
        "Strength of Materials; Engineering Materials; Workshop!WSH; Fluids Laboratory!MEL",
        "Kinematics of Machinery; Thermal Engineering; Design of Machine Elements; Metrology; Heat Transfer; "
        "Automobile Engineering?; Thermal Laboratory!MEL; CAD Laboratory!CL5,CL4",
        "Finite Element Analysis; Mechatronics; Power Plant Engineering; Additive Manufacturing?; "
        f"Professional Ethics@MGT; Mechatronics Laboratory!MEL,WSH; {_PROJECT}"), 100_000),
    Degree("CIV", "B.E. Civil Engineering", "B.E. Civil", 2, "CIV", (
        _FIRST,
        "Numerical Methods@MAT; Mechanics of Solids; Surveying; Construction Materials; Fluid Mechanics@MEC; "
        "Soil Mechanics; Survey Practice!GR1; Materials Laboratory!CVL",
        "Structural Analysis; Concrete Structures; Water Supply Engineering; Foundation Engineering; Highway "
        "Engineering; "
        "Green Buildings?; Concrete Laboratory!CVL; Drawing Laboratory!CL5,CL3",
        "Steel Structures; Estimation and Costing; Earthquake Engineering; Coastal Engineering?; "
        f"Professional Ethics@MGT; Environmental Laboratory!CVL,CHL; {_PROJECT}"), 95_000),
    Degree("MCS", "M.E. Computer Science and Engineering", "M.E. CSE", 1, "CSE", (
        "Applied Mathematics@MAT; Advanced Algorithms; Advanced Databases; Machine Learning Methods; Research Methods; "
        "Advanced Operating Systems; Algorithms Laboratory!CL5,CL4",
        "High Performance Computing; Natural Language Processing?; Thesis*; Seminar"), 78_000, 30, 21),
    Degree("MVL", "M.E. VLSI Design", "M.E. VLSI", 1, "ECE", (
        "Applied Mathematics@MAT; Digital System Design; Analog IC Design; Device Modelling; Research Methods; "
        "Testing of VLSI Circuits; VLSI Laboratory!ECM,CL5",
        "Low Power Design; System on Chip?; Thesis*; Seminar"), 78_000, 30, 21),
    Degree("MSE", "M.E. Structural Engineering", "M.E. Structural", 1, "CIV", (
        "Applied Mathematics@MAT; Theory of Elasticity; Structural Dynamics; Advanced Concrete Design; Research "
        "Methods; "
        "Finite Element Methods; Structures Laboratory!CVL",
        "Bridge Engineering; Prefabricated Structures?; Thesis*; Seminar"), 78_000, 30, 21),
)  # fmt: skip
COURSES = Courses(DEGREES)

#: Department → questions as "text|right answer|wrong|wrong|wrong"; simple ones that hold in every syllabus.
QUESTIONS = {
    "MAT": SCHOOL_QUESTIONS["MAT"],
    "PHY": SCHOOL_QUESTIONS["PHY"],
    "CHE": SCHOOL_QUESTIONS["CHE"],
    "ENG": SCHOOL_QUESTIONS["ENG"],
    "CSE": (
        "Which structure works last in, first out?|stack|queue|tree|graph",
        "Binary search in a sorted list of n values takes|O(log n)|O(n)|O(n log n)|O(1)",
        "Which SQL word removes double rows from a result?|DISTINCT|UNIQUE KEY|GROUP|ORDER",
        "Which layer of the OSI model finds the way between networks?|network layer|data link layer|session layer|"
        "physical layer",
    ),
    "ECE": (
        "A NAND gate gives 0 when|both inputs are 1|both inputs are 0|one input is 0|no input is 1",
        "The bandwidth of a signal is measured in|hertz|volt|ohm|farad",
        "By the sampling theorem the sampling rate is at least|twice the highest frequency|the highest frequency|"
        "half the highest frequency|ten times the lowest frequency",
        "Which diode is used to hold a voltage constant?|Zener diode|LED|photodiode|tunnel diode",
    ),
    "EEE": (
        "A transformer changes|the voltage|the frequency|the power factor to one|direct into alternating current",
        "The unit of electrical energy on a bill is|kilowatt hour|kilowatt|volt|ampere",
        "In a balanced star connection the line voltage is|√3 times the phase voltage|equal to the phase voltage|"
        "half the phase voltage|three times the phase voltage",
        "Which law gives the sum of currents at a node?|Kirchhoff's current law|Ohm's law|Lenz's law|Coulomb's law",
    ),
    "MEC": (
        "The first law of thermodynamics is about|conservation of energy|entropy|absolute zero|heat pumps only",
        "The slope of the stress-strain curve in the elastic range is|Young's modulus|Poisson's ratio|yield stress|"
        "hardness",
        "A flow with a Reynolds number of 500 in a pipe is|laminar|turbulent|supersonic|choked",
        "Which process joins metals with an electric arc?|arc welding|forging|casting|turning",
    ),
    "CIV": (
        "Concrete is strong in|compression|tension|torsion only|no direction",
        "The slump test shows|the workability of concrete|the strength of steel|the hardness of water|the age of "
        "cement",
        "Levelling finds|differences in height|the area of a field|the strength of soil|the angle of the sun",
        "A simply supported beam under a load in the middle bends most|in the middle|at the left end|at the right end|"
        "nowhere",
    ),
}  # fmt: skip
