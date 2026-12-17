from rules import match

def apply(options):
    match options:
        case {"callback": match}:
            return match(1)

if __name__ == "__main__":
    print("Local", apply({"callback": lambda n: n + 10}))
    print("Imported", match(2))
