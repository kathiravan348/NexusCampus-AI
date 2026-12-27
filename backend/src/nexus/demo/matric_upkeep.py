"""Repairs, regular services and rooms booked at the Matric school (NEX-919), a draft."""

from nexus.demo.house_plan import Booking, Repair, Service

REPAIRS = (
    Repair("electrical", "normal", "One fan does not turn.", "CLASSES", "Condenser changed."),
    Repair("electrical", "normal", "Two tube lights flicker.", "CLASSES", "Tube lights changed."),
    Repair("electrical", "urgent", "The switchboard gives sparks.", "CLASSES", "Switchboard changed and tested."),
    Repair("plumbing", "high", "The tap at the wash place does not close.", "GR1", "New tap fitted."),
    Repair("plumbing", "normal", "The sink drains slowly.", "CHL", "Pipe cleaned."),
    Repair("carpentry", "normal", "A bench is loose, second row.", "CLASSES", "Screws changed, bench is firm."),
    Repair("carpentry", "low", "The cupboard door does not shut.", "CLASSES", "Hinge changed."),
    Repair("it", "normal", "The computer does not start.", "PC", "Power supply changed."),
    Repair("it", "normal", "The smart board does not follow the pen.", "BOARD", "Set up again, works."),
    Repair("it", "high", "No internet in the computer lab.", "CL1", "Cable at the switch was loose."),
    Repair("cleaning", "high", "Water on the floor near the door.", "HALL", "Cleaned and dried."),
    Repair("cleaning", "low", "Bird nest on the window.", "LIB", "Moved to the garden wall with care."),
    Repair("civil", "normal", "Plaster falls from the wall near the window.", "CLASSES", "Wall repaired and painted."),
    Repair("other", "high", "The bus door closes slowly.", "BUS", "Door spring changed at the workshop."),
    Repair("other", "normal", "A seat cover is torn, third row.", "BUS", "Cover changed."),
    Repair("other", "normal", "The water from the plant tastes odd.", "WATER", "Filter changed, water tested."),
)
SERVICES = (
    Service("Bus service: brakes, tyres and oil", 90, "BUS", "DRIVER", 6),
    Service("Generator service", 180, "GEN", "CARE", 41),
    Service("Change the filters of the water plant", 60, "WATER", "CARE", -4),
    Service("Check fire extinguishers", 180, "HALL", "CARE", 23),
    Service("Check gas pipes and burners", 90, "CHL", "LAB", 12),
    Service("Clean the computer lab, fans and cables", 60, "CL1", "LAB", 9),
    Service("Clean the computer lab, fans and cables", 60, "CL2", "LAB", 16),
    Service("Check the play area and the poles", 30, "GR1", "PET", 3),
)
BOOKINGS = (
    Booking("Science club", "PHL", 3, "16:20", "17:20", 28, "PGT", 1),
    Booking("Staff meeting", "HALL", 6, "12:30", "13:30", 95, "VHEAD", 4),
    Booking("Practice for the school choir", "HALL", 2, "16:20", "17:10", 45, "PRT", 2),
    Booking("Talk for parents of Classes 10 and 12", "HALL", 6, "14:00", "16:00", 380, "VHEAD", 8),
    Booking("Chess club", "LIB", 4, "16:20", "17:20", 22, "BTT", 2),
    Booking("Table tennis, practice for the district games", "IND", 5, "16:20", "17:30", 16, "PET", 1),
    Booking("Coding club", "CL2", 1, "16:20", "17:20", 34, "BTT", 2),
    Booking("Drama practice for the annual day", "HALL", 4, "16:20", "17:45", 60, "PRT", 3),
)
